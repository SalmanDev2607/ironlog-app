// IronLog offline-first cloud backup.
import { ensureClient, getClient, hasSavedAuthSession, supportsCloudAuth } from './supabase.js';
import {
  getState, getLocalAccount, normalizeState, mergeTrainingStates,
  replaceSyncedState, setOnSaveListener, switchLocalAccount
} from './state.js';

export const SYNC_STATUS = {
  GUEST: 'guest',
  PENDING: 'pending',
  SYNCING: 'syncing',
  SYNCED: 'synced',
  OFFLINE: 'offline',
  ERROR: 'error'
};

let currentSyncStatus = SYNC_STATUS.GUEST;
let statusListeners = [];
let pushTimer;
let lastSyncedTime = null;
let currentUser = null;
let activeSync = null;
let authSubscription = null;
let onUpdate = null;

export function onSyncStatusChange(listener) {
  statusListeners.push(listener);
}

function setSyncStatus(status) {
  currentSyncStatus = status;
  for (const listener of statusListeners) listener();
}

export function getSyncStatus() {
  return { status: currentSyncStatus, user: currentUser, lastSynced: lastSyncedTime };
}

export const mergeStates = mergeTrainingStates;

function cloudSnapshot(state) {
  const { a, ov, x, ...snapshot } = state;
  return snapshot;
}

function canonicalJson(value) {
  return JSON.stringify(value, (_, item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    return Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]));
  });
}

async function synchronize(client, job) {
  const { userId } = job;
  try {
    setSyncStatus(SYNC_STATUS.SYNCING);
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data, error } = await client.from('user_data')
        .select('state, updated_at').eq('user_id', userId).maybeSingle();
      if (activeSync !== job) return false;
      if (error) throw error;

      const local = getState();
      const remote = data?.state ? normalizeState(data.state) : null;
      const merged = mergeStates(local, remote);
      let snapshot = cloudSnapshot(merged);
      if (canonicalJson(snapshot) !== canonicalJson(cloudSnapshot(local))) {
        if (!replaceSyncedState(merged)) throw new Error('Could not update the local backup.');
        snapshot = cloudSnapshot(getState());
        onUpdate?.();
      }

      if (!remote || canonicalJson(snapshot) !== canonicalJson(cloudSnapshot(remote))) {
        const updatedAt = new Date(Math.max(Date.now(), (Date.parse(data?.updated_at) || 0) + 1)).toISOString();
        const row = { user_id: userId, state: snapshot, updated_at: updatedAt };
        if (data) {
          const update = client.from('user_data').update(row).eq('user_id', userId);
          const matched = data.updated_at == null ? update.is('updated_at', null) : update.eq('updated_at', data.updated_at);
          const result = await matched.select('user_id').maybeSingle();
          if (activeSync !== job) return false;
          if (result.error) throw result.error;
          if (!result.data) continue;
        } else {
          const result = await client.from('user_data').insert(row);
          if (activeSync !== job) return false;
          if (result.error?.code === '23505') continue;
          if (result.error) throw result.error;
        }
      }

      lastSyncedTime = new Date();
      setSyncStatus(pushTimer || job.requested ? SYNC_STATUS.PENDING : SYNC_STATUS.SYNCED);
      return true;
    }
    throw new Error('Another device updated this backup. Try syncing again.');
  } catch (err) {
    console.warn('Cloud sync failed:', err.message);
    if (activeSync === job) setSyncStatus(navigator.onLine ? SYNC_STATUS.ERROR : SYNC_STATUS.OFFLINE);
    return false;
  }
}

export async function pullFromCloud() {
  if (!navigator.onLine) {
    setSyncStatus(SYNC_STATUS.OFFLINE);
    return false;
  }
  const client = getClient();
  const userId = currentUser?.id;
  if (!client || !userId) return false;
  clearTimeout(pushTimer);
  pushTimer = undefined;
  if (activeSync?.userId === userId) {
    activeSync.requested = true;
    return activeSync.promise;
  }

  const job = { userId, requested: false, promise: null };
  activeSync = job;
  job.promise = Promise.resolve().then(async () => {
    if (activeSync !== job) return false;
    let success;
    do {
      job.requested = false;
      success = await synchronize(client, job);
    } while (job.requested && activeSync === job && navigator.onLine);
    return activeSync === job && success;
  });
  try {
    return await job.promise;
  } finally {
    if (activeSync === job) activeSync = null;
  }
}

function scheduleCloudPush() {
  if (!currentUser) return;
  clearTimeout(pushTimer);
  pushTimer = undefined;
  if (!navigator.onLine) {
    setSyncStatus(SYNC_STATUS.OFFLINE);
    return;
  }
  setSyncStatus(SYNC_STATUS.PENDING);
  pushTimer = setTimeout(() => {
    pushTimer = undefined;
    pullFromCloud();
  }, 1500);
}

function applyAuthUser(user) {
  if (user?.id === currentUser?.id && (user || !getLocalAccount())) return;
  clearTimeout(pushTimer);
  pushTimer = undefined;
  activeSync = null;
  if (user) switchLocalAccount(user.id);
  else if (getLocalAccount()) switchLocalAccount(null);
  currentUser = user || null;
  lastSyncedTime = null;
  setSyncStatus(user ? SYNC_STATUS.PENDING : SYNC_STATUS.GUEST);
  onUpdate?.();
  if (user) setTimeout(() => pullFromCloud(), 0);
}

export async function connectSync() {
  if (!supportsCloudAuth() || authSubscription) return;
  try {
    const client = await ensureClient();
    if (authSubscription) return;
    const { data } = client.auth.onAuthStateChange((event, session) => {
      // Avoid network work inside Supabase's auth callback. Initial session absence
      // can indicate an unreachable server, so leave the browser's log accessible.
      if (session?.user || event === 'SIGNED_OUT') {
        try {
          applyAuthUser(session?.user || null);
        } catch (err) {
          console.warn('Could not activate account on this device:', err.message);
          setSyncStatus(SYNC_STATUS.ERROR);
        }
      }
    });
    authSubscription = data.subscription;
  } catch (err) {
    setSyncStatus(navigator.onLine ? SYNC_STATUS.ERROR : SYNC_STATUS.OFFLINE);
  }
}

export function disconnectSync() {
  authSubscription?.unsubscribe();
  authSubscription = null;
  applyAuthUser(null);
}

export function initSync(onUpdateCallback) {
  onUpdate = onUpdateCallback;
  setOnSaveListener(scheduleCloudPush);
  if (!supportsCloudAuth()) return;
  window.addEventListener('online', () => {
    if (currentUser) pullFromCloud();
    else if (hasSavedAuthSession()) connectSync();
  });
  window.addEventListener('offline', () => setSyncStatus(SYNC_STATUS.OFFLINE));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && navigator.onLine && currentUser) pullFromCloud();
  });
}
