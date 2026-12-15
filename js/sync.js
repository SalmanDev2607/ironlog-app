// IronLog offline-first cloud backup.
import { cloud } from './firebase.js';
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
      const data = await client.backup.read(userId);
      if (activeSync !== job) return false;
      if (data?.conflict) continue;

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
        const written = await client.backup.write(userId, snapshot, data?.revision || 0);
        if (activeSync !== job) return false;
        if (!written) continue;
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
  const client = cloud.getClient();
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
  if (user) switchLocalAccount('firebase:' + user.id);
  else if (getLocalAccount()) switchLocalAccount(null);
  currentUser = user || null;
  lastSyncedTime = null;
  setSyncStatus(user ? SYNC_STATUS.PENDING : SYNC_STATUS.GUEST);
  onUpdate?.();
  if (user) setTimeout(() => pullFromCloud(), 0);
}

export async function connectSync({ required = false } = {}) {
  if (!cloud.supportsCloudAuth() || authSubscription) return;
  try {
    const client = await cloud.ensureClient();
    if (authSubscription) return;
    authSubscription = client.listen(user => {
      try {
        if (user || currentUser) applyAuthUser(user);
      } catch {
        setSyncStatus(SYNC_STATUS.ERROR);
      }
    });
  } catch (err) {
    setSyncStatus(navigator.onLine ? SYNC_STATUS.ERROR : SYNC_STATUS.OFFLINE);
    // Interactive login must stop here. Otherwise the provider immediately
    // repeats the same failed initialization and doubles the wait.
    if (required) throw err;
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
  if (!cloud.supportsCloudAuth()) return;
  window.addEventListener('online', () => {
    if (currentUser) pullFromCloud();
    else if (cloud.hasSavedAuthSession()) connectSync();
  });
  window.addEventListener('offline', () => setSyncStatus(SYNC_STATUS.OFFLINE));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && navigator.onLine && currentUser) pullFromCloud();
  });
}
