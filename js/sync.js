// IronLog offline-first cloud backup.
import { ensureClient, getClient, supportsCloudAuth } from './supabase.js';
import {
  compareWorkouts, DEFAULT_STATE, getState, getLocalAccount, normalizeState,
  replaceSyncedState, setOnSaveListener, switchLocalAccount, SYNC_FIELDS, workoutKey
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

function mergeDatedEntries(key, local, remote, clocks) {
  const localEntries = new Map(local[key].map(entry => [entry.d, entry]));
  const remoteEntries = new Map(remote[key].map(entry => [entry.d, entry]));
  const dates = new Set([...localEntries.keys(), ...remoteEntries.keys()]);
  return [...dates].sort().flatMap(date => {
    const clock = `${key}:${date}`;
    const localTime = local._sync[clock] || 0;
    const remoteTime = remote._sync[clock] || 0;
    if (localTime || remoteTime) clocks[clock] = Math.max(localTime, remoteTime);
    const entry = localTime >= remoteTime && (localTime || localEntries.has(date))
      ? localEntries.get(date)
      : remoteEntries.get(date);
    return entry ? [entry] : [];
  });
}

export function mergeStates(local, remote) {
  if (!remote) return local;
  const merged = { ...local, _sync: { ...remote._sync, ...local._sync } };
  for (const [field, time] of Object.entries(remote._sync)) {
    merged._sync[field] = Math.max(time, local._sync[field] || 0);
  }
  for (const key of SYNC_FIELDS) {
    const localTime = local._sync[key] || 0;
    const remoteTime = remote._sync[key] || 0;
    if (remoteTime > localTime || (!localTime && !remoteTime && local[key] === DEFAULT_STATE[key])) {
      merged[key] = remote[key];
    }
  }

  merged.w = mergeDatedEntries('w', local, remote, merged._sync);
  merged.m = mergeDatedEntries('m', local, remote, merged._sync);
  const workouts = new Map(remote.s.map(workout => [workoutKey(workout), workout]));
  for (const workout of local.s) workouts.set(workoutKey(workout), workout);
  merged.s = [...workouts.values()].sort(compareWorkouts);
  merged.customExercises = { ...remote.customExercises, ...local.customExercises };
  return merged;
}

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

async function synchronize(client, userId) {
  try {
    setSyncStatus(SYNC_STATUS.SYNCING);
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data, error } = await client.from('user_data')
        .select('state, updated_at').eq('user_id', userId).maybeSingle();
      if (currentUser?.id !== userId) return false;
      if (error) throw error;

      const local = getState();
      const remote = data?.state ? normalizeState(data.state) : null;
      const merged = mergeStates(local, remote);
      const snapshot = cloudSnapshot(merged);
      if (canonicalJson(snapshot) !== canonicalJson(cloudSnapshot(local))) {
        replaceSyncedState(merged);
        onUpdate?.();
      }

      if (!remote || canonicalJson(snapshot) !== canonicalJson(cloudSnapshot(remote))) {
        const updatedAt = new Date(Math.max(Date.now(), (Date.parse(data?.updated_at) || 0) + 1)).toISOString();
        const row = { user_id: userId, state: snapshot, updated_at: updatedAt };
        if (data) {
          const result = await client.from('user_data').update(row).eq('user_id', userId)
            .eq('updated_at', data.updated_at).select('user_id').maybeSingle();
          if (currentUser?.id !== userId) return false;
          if (result.error) throw result.error;
          if (!result.data) continue;
        } else {
          const result = await client.from('user_data').insert(row);
          if (currentUser?.id !== userId) return false;
          if (result.error?.code === '23505') continue;
          if (result.error) throw result.error;
        }
      }

      lastSyncedTime = new Date();
      setSyncStatus(pushTimer ? SYNC_STATUS.PENDING : SYNC_STATUS.SYNCED);
      return true;
    }
    throw new Error('Another device updated this backup. Try syncing again.');
  } catch (err) {
    console.warn('Cloud sync failed:', err.message);
    if (currentUser?.id === userId) setSyncStatus(navigator.onLine ? SYNC_STATUS.ERROR : SYNC_STATUS.OFFLINE);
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
  if (activeSync?.userId === userId) return activeSync.promise;

  clearTimeout(pushTimer);
  pushTimer = undefined;
  const promise = synchronize(client, userId);
  activeSync = { userId, promise };
  try {
    return await promise;
  } finally {
    if (activeSync?.promise === promise) activeSync = null;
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
  pushTimer = setTimeout(async () => {
    // Let any read/write in flight finish before sending subsequent changes.
    await activeSync?.promise;
    pullFromCloud();
  }, 1500);
}

function applyAuthUser(user) {
  if (user?.id === currentUser?.id && (user || !getLocalAccount())) return;
  clearTimeout(pushTimer);
  pushTimer = undefined;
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
    else connectSync();
  });
  window.addEventListener('offline', () => setSyncStatus(SYNC_STATUS.OFFLINE));
}
