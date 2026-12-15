// IronLog State Management & Persistence

import { MEASUREMENT_KEYS, MUSCLE_GROUPS, MUSCLE_TO_MEASUREMENT, getMuscleScore, getLocalDate, getLatestMeasurements } from './exercises.js';
import { normalizePlan, cleanPlanTargets, getTrainingSchedule } from './planner.js';
import { isExerciseVideoId } from './exercise-videos.js';

const STORAGE_KEY = 'il';
const ACCOUNT_KEY = 'il.local-account';

export const DEFAULT_STATE = {
  p: null, // Profile: { g: 'm', a: 28, h: 178, w: 75, o: 'gain', l: 'i', pri: [] }
  plan: null, // Personalized workout preferences
  w: [],   // Weight log: [{ d: '2026-10-24', w: 75.0 }]
  m: [],   // Body measurements: [{ d: '2026-10-24', v: { chest: 100, ... } }]
  s: [],   // Completed workouts: [{ d: '2026-10-24', n: 'Push A', start, end, sets: [] }]
  a: null, // Active workout session
  pr: null,// Prediction for next month
  c: null, // Comparison of last month's prediction vs actual
  ov: null,// Day override: { d: '2026-10-24', i: 0 }
  x: null, // Daily exercise modifications: { d: '2026-10-24', rm: [], add: [], fo: [] }
  u: 'cm', // Length unit: 'cm' | 'in'
  wu: 'kg',// Weight unit: 'kg' | 'lbs'
  theme: 'dark', // 'dark' | 'light' | 'system'
  restTimerDuration: 90, // seconds
  soundEnabled: true,
  hapticsEnabled: true,
  customExercises: {},
  routines: {},
  routineSchedule: null, // Weekday to routine ID
  _sync: {}
};

let AppState = structuredClone(DEFAULT_STATE);
let savedState = structuredClone(DEFAULT_STATE);
let localAccount = null;
let onSaveListener = null;
let lastStoredJson = null;
let storageError = null;

export const SYNC_FIELDS = ['p', 'plan', 'u', 'wu', 'theme', 'restTimerDuration', 'soundEnabled', 'hapticsEnabled', 'pr', 'c', 'routineSchedule'];
const SYNC_COLLECTIONS = ['w', 'm', 's', 'routines', 'customExercises'];
const DEVICE_FIELDS = ['a', 'ov', 'x'];

export function getTodayDate(date = new Date()) {
  return getLocalDate(date);
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value);
}

function positiveNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function cleanWorkoutMods(mods) {
  if (!validDate(mods?.d)) return null;
  return { d: mods.d, add: cleanExerciseIds(mods.add), rm: cleanExerciseIds(mods.rm), fo: cleanExerciseIds(mods.fo) };
}

export function getWorkoutMods(state, active, date) {
  const day = active?.d || getTodayDate(date);
  const mods = active?.x || state.x;
  if (!active?.starter && mods?.d === day) return mods;
  return { d: day, add: [], rm: [], fo: [] };
}

function cleanWorkout(workout) {
  if (!isRecord(workout) || !positiveNumber(workout.start) || !Number.isFinite(new Date(workout.start).getTime()) ||
      !Array.isArray(workout.sets)) return null;
  const sets = workout.sets.flatMap(set => {
    const ex = set?.ex || set?.id;
    if (typeof ex !== 'string' || !Number.isFinite(set.w) || set.w < 0 ||
        !Number.isInteger(set.r) || set.r < 1 || set.done === false) return [];
    const clean = { ex, w: set.w, r: set.r };
    if (set.type === 'warmup') clean.type = 'warmup';
    return [clean];
  });
  const clean = { ...workout, sets };
  if (typeof workout.key !== 'string' || !workout.key || workout.key.length > 220) delete clean.key;
  if (typeof workout.notes === 'string') clean.notes = workout.notes.slice(0, 1000);
  else delete clean.notes;
  if (Array.isArray(workout.exerciseIds)) clean.exerciseIds = cleanExerciseIds(workout.exerciseIds);
  else delete clean.exerciseIds;
  if (workout.starter !== true || !clean.exerciseIds) delete clean.starter;
  if (workout.planDay && clean.exerciseIds) {
    const targets = cleanPlanTargets(workout.planDay.targets, clean.exerciseIds);
    const minutes = workout.planDay.minutes;
    if (Object.keys(targets).length && Number.isInteger(minutes) && minutes >= 0 && minutes <= 75) {
      clean.planDay = { targets, minutes, activity: workout.planDay.activity === 10 ? 10 : 0 };
    } else delete clean.planDay;
  } else delete clean.planDay;
  const rest = workout.rest;
  if (Number.isInteger(rest?.pausedSeconds) && rest.pausedSeconds > 0) clean.rest = { pausedSeconds: rest.pausedSeconds };
  else if (Number.isFinite(rest?.deadline) && rest.deadline > 0) clean.rest = { deadline: rest.deadline };
  else delete clean.rest;
  return clean;
}

export function normalizeState(raw) {
  const state = structuredClone(DEFAULT_STATE);
  if (!isRecord(raw)) return state;
  const profile = raw.p;
  if (isRecord(profile) && (['b', 'i', 'a'].includes(profile.l) || (positiveNumber(profile.h) && positiveNumber(profile.w)))) {
    state.p = {
      ...profile,
      a: positiveNumber(profile.a) ? profile.a : null,
      h: positiveNumber(profile.h) ? profile.h : null,
      w: positiveNumber(profile.w) ? profile.w : null,
      pri: Array.isArray(profile.pri) ? profile.pri.filter(m => MUSCLE_GROUPS.includes(m)) : []
    };
  }
  state.plan = normalizePlan(raw.plan);
  for (const key of ['w', 'm']) {
    if (!Array.isArray(raw[key])) continue;
    const entries = new Map();
    for (const entry of raw[key]) {
      if (!validDate(entry?.d)) continue;
      if (key === 'w' && positiveNumber(entry.w)) entries.set(entry.d, { d: entry.d, w: entry.w });
      if (key === 'm' && isRecord(entry.v)) {
        const values = Object.fromEntries(MEASUREMENT_KEYS.flatMap(name => {
          const value = entry.v[name] ?? (name === 'bicep' ? entry.v.arm : undefined);
          return positiveNumber(value) ? [[name, value]] : [];
        }));
        if (Object.keys(values).length) entries.set(entry.d, { d: entry.d, v: { ...entries.get(entry.d)?.v, ...values } });
      }
    }
    state[key] = [...entries.values()].sort((a, b) => a.d.localeCompare(b.d));
  }
  if (Array.isArray(raw.s)) {
    const sessions = new Map();
    for (const rawWorkout of raw.s) {
      // Legacy history may use date and routine name instead of a start timestamp.
      const workout = cleanWorkout({ ...rawWorkout, start: rawWorkout?.start || Date.parse(rawWorkout?.d) });
      if (workout && validDate(workout.d) && typeof workout.n === 'string') {
        if (!rawWorkout.start) delete workout.start;
        sessions.set(workoutKey(workout), workout);
      }
    }
    state.s = [...sessions.values()].sort(compareWorkouts);
  }
  state.a = cleanWorkout(raw.a);
  if (state.a) {
    if (!validDate(state.a.d)) state.a.d = getTodayDate(new Date(state.a.start));
    if (state.a.x) state.a.x = cleanWorkoutMods(state.a.x);
  }
  if (isRecord(raw.pr) && isRecord(raw.pr.e) && positiveNumber(raw.pr.wt)) state.pr = raw.pr;
  if (isRecord(raw.c) && isRecord(raw.c.pred) && isRecord(raw.c.act) && positiveNumber(raw.c.wp) && positiveNumber(raw.c.wa)) state.c = raw.c;
  if (validDate(raw.ov?.d)) {
    if (Number.isInteger(raw.ov.i)) state.ov = { d: raw.ov.d, i: raw.ov.i };
    if (isRoutineId(raw.ov.r)) state.ov = { d: raw.ov.d, r: raw.ov.r };
  }
  state.x = cleanWorkoutMods(raw.x);
  if (raw.wu === 'lbs') state.wu = 'lbs';
  if (raw.u === 'in') state.u = 'in';
  if (['light', 'dark', 'system'].includes(raw.theme)) state.theme = raw.theme;
  if (Number.isInteger(raw.restTimerDuration) && raw.restTimerDuration >= 5 && raw.restTimerDuration <= 900) {
    state.restTimerDuration = raw.restTimerDuration;
  }
  if (typeof raw.soundEnabled === 'boolean') state.soundEnabled = raw.soundEnabled;
  if (typeof raw.hapticsEnabled === 'boolean') state.hapticsEnabled = raw.hapticsEnabled;
  if (isRecord(raw.customExercises)) {
    for (const [id, ex] of Object.entries(raw.customExercises)) {
      if (!isExerciseId(id) || !isRecord(ex) ||
          typeof ex.name !== 'string' || !MUSCLE_GROUPS.includes(ex.primary)) continue;
      state.customExercises[id] = {
        name: ex.name,
        primary: ex.primary,
        secondary: Array.isArray(ex.secondary) ? ex.secondary.filter(m => MUSCLE_GROUPS.includes(m)) : [],
        steps: Array.isArray(ex.steps) ? ex.steps.filter(step => typeof step === 'string') : [],
        mistakes: typeof ex.mistakes === 'string' ? ex.mistakes : '',
        weightFactor: Number.isFinite(ex.weightFactor) && ex.weightFactor >= 0 ? ex.weightFactor : 0
      };
      if (isExerciseVideoId(ex.videoId)) state.customExercises[id].videoId = ex.videoId;
    }
  }
  if (isRecord(raw.routines)) {
    for (const [id, routine] of Object.entries(raw.routines)) {
      if (!isRoutineId(id) || !isRecord(routine) || typeof routine.name !== 'string') continue;
      const name = routine.name.trim().slice(0, 60);
      const ids = cleanExerciseIds(routine.exerciseIds);
      if (!name || !ids.length) continue;
      const targets = cleanPlanTargets(routine.targets, ids);
      state.routines[id] = { name, exerciseIds: ids };
      if (Object.keys(targets).length) state.routines[id].targets = targets;
    }
  }
  if (isRecord(raw.routineSchedule)) {
    const schedule = Object.fromEntries(Object.entries(raw.routineSchedule)
      .filter(([day, id]) => /^[0-6]$/.test(day) && isRoutineId(id)));
    if (Object.keys(schedule).length) state.routineSchedule = schedule;
  }
  if (isRecord(raw._sync)) {
    state._sync = Object.fromEntries(Object.entries(raw._sync).filter(([key, time]) =>
      positiveNumber(time) && isSyncKey(key)));
  }
  return state;
}

function isExerciseId(id) {
  return typeof id === 'string' && /^[a-z0-9_]+$/i.test(id) && !Object.hasOwn(Object.prototype, id);
}

function cleanExerciseIds(ids) {
  return Array.isArray(ids) ? [...new Set(ids.filter(isExerciseId))] : [];
}

function isRoutineId(id) {
  return typeof id === 'string' && /^routine_[\w-]+$/.test(id);
}

function isSyncKey(key) {
  const [type, date, field] = key.split(':');
  return SYNC_FIELDS.includes(key) || /^[wm]:\d{4}-\d{2}-\d{2}$/.test(key) ||
    (type === 'm' && validDate(date) && MEASUREMENT_KEYS.includes(field)) ||
    (type === 'customExercises' && isExerciseId(date) && field === undefined) ||
    (key.startsWith('s:') && key.length < 240) || (key.startsWith('routines:') && isRoutineId(key.slice(9)));
}

export function workoutKey(workout) {
  return workout.key || `${workout.d}_${workout.start || workout.n}`;
}

export function compareWorkouts(a, b) {
  return a.d.localeCompare(b.d) || (a.start || 0) - (b.start || 0);
}

function stateStorageKey(account) {
  return account ? `${STORAGE_KEY}.account.${account}` : STORAGE_KEY;
}

function readSavedState(account) {
  const raw = localStorage.getItem(stateStorageKey(account));
  const state = normalizeState(JSON.parse(raw));
  lastStoredJson = raw;
  return state;
}

export function loadState() {
  try {
    localAccount = localStorage.getItem(ACCOUNT_KEY);
    return reloadCurrentState();
  } catch (err) {
    console.error('Failed to load IronLog data:', err);
    AppState = structuredClone(DEFAULT_STATE);
  }
  savedState = structuredClone(AppState);
  return AppState;
}

export function reloadCurrentState() {
  AppState = readSavedState(localAccount);
  savedState = structuredClone(AppState);
  return AppState;
}

export function getLocalAccount() {
  return localAccount;
}

export function switchLocalAccount(account) {
  if (account === localAccount) return;
  // Claim a legacy or guest log only for the first account that opens it.
  const guest = !localAccount && account && !localStorage.getItem('il.guest-claimed');
  const existing = account && localStorage.getItem(stateStorageKey(account));
  if (guest && !existing) {
    localStorage.setItem(stateStorageKey(account), JSON.stringify(AppState));
    localStorage.setItem('il.guest-claimed', account);
    localStorage.removeItem(STORAGE_KEY);
  }
  const nextState = readSavedState(account);
  if (account) localStorage.setItem(ACCOUNT_KEY, account);
  else localStorage.removeItem(ACCOUNT_KEY);
  localAccount = account;
  AppState = nextState;
  savedState = structuredClone(AppState);
}

export function setOnSaveListener(fn) {
  onSaveListener = fn;
}

function syncCollection(state, key) {
  if (key === 'routines' || key === 'customExercises') return new Map(Object.entries(state[key]));
  return new Map(state[key].map(entry => [key === 's' ? workoutKey(entry) : entry.d, entry]));
}

function mergeMeasurementFields(a, b, local, remote, mergedClocks) {
  const dayKey = `m:${a.d}`;
  const values = {};
  for (const field of MEASUREMENT_KEYS) {
    const key = `${dayKey}:${field}`;
    const mine = a.v[field];
    const theirs = b.v[field];
    if (mine === undefined && theirs === undefined) continue;
    const mineAt = local._sync[key] ?? (mine !== undefined ? local._sync[dayKey] ?? 0 : 0);
    const theirsAt = remote._sync[key] ?? (theirs !== undefined ? remote._sync[dayKey] ?? 0 : 0);
    let value;
    if (mineAt > theirsAt) value = mine;
    else if (theirsAt > mineAt) value = theirs;
    else if (mine !== undefined && theirs !== undefined && mineAt) value = Math.max(mine, theirs);
    else value = mine ?? theirs;
    if (value !== undefined) values[field] = value;
    if (mineAt || theirsAt) mergedClocks[key] = Math.max(mineAt, theirsAt);
  }
  return { d: a.d, v: values };
}

function mergeCollection(local, remote, key, mergedClocks) {
  const mine = syncCollection(local, key);
  const theirs = syncCollection(remote, key);
  for (const id of new Set([...mine.keys(), ...theirs.keys()])) {
    if (key === 'm' && mine.has(id) && theirs.has(id)) {
      mine.set(id, mergeMeasurementFields(mine.get(id), theirs.get(id), local, remote, mergedClocks));
      continue;
    }
    const clock = `${key}:${id}`;
    const mineAt = local._sync[clock] || 0;
    const theirsAt = remote._sync[clock] || 0;
    if (theirsAt > mineAt || (!mineAt && !theirsAt && !mine.has(id))) {
      if (theirs.has(id)) mine.set(id, theirs.get(id));
      else mine.delete(id);
    }
  }
  if (key === 'routines' || key === 'customExercises') return Object.fromEntries(mine);
  const entries = [...mine.values()];
  return entries.sort(key === 's' ? compareWorkouts : (a, b) => a.d.localeCompare(b.d));
}

export function mergeTrainingStates(local, remote) {
  if (!remote) return local;
  const merged = { ...local, _sync: { ...local._sync } };
  for (const [key, time] of Object.entries(remote._sync)) {
    merged._sync[key] = Math.max(time, local._sync[key] || 0);
  }
  for (const key of SYNC_FIELDS) {
    const mineAt = local._sync[key] || 0;
    const theirsAt = remote._sync[key] || 0;
    if (theirsAt > mineAt || (!mineAt && !theirsAt && local[key] === DEFAULT_STATE[key])) merged[key] = remote[key];
  }
  for (const key of SYNC_COLLECTIONS) merged[key] = mergeCollection(local, remote, key, merged._sync);
  return merged;
}

function sameStateValue(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function stampLocalChanges(clocks) {
  const now = Date.now();
  const stamp = key => {
    clocks[key] = Math.max(now, (clocks[key] || 0) + 1);
  };
  for (const key of SYNC_FIELDS) {
    if (!sameStateValue(AppState[key], savedState[key])) stamp(key);
  }
  for (const key of SYNC_COLLECTIONS) {
    const previous = syncCollection(savedState, key);
    const latest = syncCollection(AppState, key);
    for (const id of new Set([...previous.keys(), ...latest.keys()])) {
      const before = previous.get(id);
      const after = latest.get(id);
      if (sameStateValue(before, after)) continue;
      const clock = `${key}:${id}`;
      if (key === 'm' && after) {
        for (const field of MEASUREMENT_KEYS) {
          const fieldClock = `${clock}:${field}`;
          if (before?.v[field] !== after.v[field]) stamp(fieldClock);
          else if (after.v[field] !== undefined) clocks[fieldClock] ??= clocks[clock] || 1;
        }
      }
      stamp(clock);
    }
  }
}

export function getStorageError() {
  return storageError;
}

export function isCurrentStorage(key) {
  return key === stateStorageKey(localAccount);
}

export function saveState({ fromCloud = false, deviceOnly = false } = {}) {
  storageError = null;
  let notify = false;
  try {
    const syncable = !fromCloud && !deviceOnly;
    let candidate = AppState;
    if (syncable) {
      candidate = { ...AppState, _sync: { ...AppState._sync } };
      stampLocalChanges(candidate._sync);
    }
    const key = stateStorageKey(localAccount);
    const onDisk = localStorage.getItem(key);
    if (onDisk !== lastStoredJson && onDisk !== null) {
      const other = normalizeState(JSON.parse(onDisk));
      const merged = mergeTrainingStates(candidate, other);
      for (const field of DEVICE_FIELDS) {
        if (sameStateValue(AppState[field], savedState[field])) merged[field] = other[field];
        else if (!sameStateValue(other[field], savedState[field]) && !sameStateValue(AppState[field], other[field])) {
          storageError = 'This workout changed in another tab. Reload this tab before editing it again.';
          return false;
        }
      }
      candidate = merged;
    }
    const next = JSON.stringify(candidate);
    if (next !== onDisk) localStorage.setItem(key, next);
    if (candidate !== AppState) Object.assign(AppState, candidate);
    lastStoredJson = next;
    savedState = structuredClone(AppState);
    notify = syncable && next !== onDisk;
  } catch (err) {
    console.error('Failed to save IronLog data:', err);
    storageError = 'This device could not save your changes. Free up storage or download a backup.';
    return false;
  }
  if (notify && onSaveListener) {
    try {
      onSaveListener();
    } catch (error) {
      console.warn('IronLog saved locally but could not schedule sync.', error);
    }
  }
  return true;
}

export function replaceSyncedState(state) {
  const previous = AppState;
  AppState = state;
  if (saveState({ fromCloud: true })) return true;
  AppState = previous;
  return false;
}

/**
 * Returns reference to current AppState
 */
export function getState() {
  return AppState;
}

/**
 * Gets the most recent recorded body weight in kg
 */
export function getLatestWeight() {
  if (AppState.w && AppState.w.length > 0) {
    return AppState.w[AppState.w.length - 1].w;
  }
  return AppState.p?.w ?? null;
}

/**
 * Unit Conversion Helpers
 */
export function formatWeight(kgVal, unit = AppState.wu) {
  if (kgVal == null || isNaN(kgVal)) return '--';
  if (unit === 'lbs') {
    return (kgVal * 2.20462).toFixed(1);
  }
  return Number(kgVal).toFixed(1);
}

export function parseWeightInput(inputVal, unit = AppState.wu, allowZero = false) {
  const val = Number(inputVal);
  if (!String(inputVal).trim() || !Number.isFinite(val) || val < 0 || (!allowZero && val === 0)) return null;
  if (unit === 'lbs') {
    return +(val / 2.20462).toFixed(2);
  }
  return +val.toFixed(2);
}

export function formatLength(cmVal, unit = AppState.u) {
  if (cmVal == null || isNaN(cmVal)) return '--';
  if (unit === 'in') {
    return (cmVal / 2.54).toFixed(1);
  }
  return Number(cmVal).toFixed(1);
}

export function parseLengthInput(inputVal, unit = AppState.u) {
  const val = Number(inputVal);
  if (!Number.isFinite(val) || val <= 0) return null;
  if (unit === 'in') {
    return +(val * 2.54).toFixed(1);
  }
  return +val.toFixed(1);
}

/**
 * Recalculates 1-month future projection based on current measurements, goal, and experience level
 */
export function updateProjection({ renewDate = false } = {}) {
  if (!AppState.p || !AppState.m.length) return;
  const currentW = getLatestWeight();
  if (currentW === null) {
    AppState.pr = null;
    return;
  }
  const lastM = getLatestMeasurements(AppState);

  const baseGainRates = { b: 0.006, i: 0.003, a: 0.0015 };
  const rate = (baseGainRates[AppState.p.l] || 0.003) * (AppState.p.o === 'lose' ? 0.5 : 1.0);

  const expected = {};
  MEASUREMENT_KEYS.forEach(k => {
    if (!positiveNumber(lastM[k])) return;
    const muscle = MUSCLE_GROUPS.find(m => MUSCLE_TO_MEASUREMENT[m] === k);
    const score = muscle ? getMuscleScore(muscle, AppState, lastM) : 1;
    const isPriority = (AppState.p.pri || []).some(m => MUSCLE_TO_MEASUREMENT[m] === k);
    const lagBoost = (score && score < 0.93) || isPriority ? 1.5 : 1.0;

    if (k === 'waist') {
      expected[k] = +(lastM[k] * (AppState.p.o === 'lose' ? 0.985 : 1.003)).toFixed(2);
    } else {
      expected[k] = +(lastM[k] * (1 + rate * lagBoost)).toFixed(2);
    }
  });

  // Extrapolate weight trend over past 14 days
  const weights = AppState.w;
  let weightChangeForecast = { gain: 0.8, lose: -2.0 }[AppState.p.o] || 0;
  if (weights.length >= 2) {
    const latest = weights.at(-1);
    const latestDay = Date.parse(latest.d);
    const first = weights.find(entry => latestDay - Date.parse(entry.d) <= 14 * 86400000);
    const days = (latestDay - Date.parse(first.d)) / 86400000;
    if (days >= 7) weightChangeForecast = (latest.w - first.w) / days * 30;
  }

  AppState.pr = {
    d: renewDate ? AppState.m.at(-1).d : (AppState.pr?.d || AppState.m.at(-1).d),
    e: expected,
    wt: +Math.max(1, currentW + weightChangeForecast).toFixed(1)
  };
}

/**
 * Export full state as JSON file
 */
export function exportStateJson() {
  downloadStateFile(JSON.stringify(AppState, null, 2), 'application/json', `ironlog-backup-${getTodayDate()}.json`);
}

function downloadStateFile(content, type, name) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Import state from JSON string
 */
export function importStateJson(jsonString) {
  try {
    const parsed = JSON.parse(jsonString);
    if (!isRecord(parsed) || !['p', 'w', 'm', 's'].some(key => Object.hasOwn(parsed, key))) {
      throw new Error('File does not appear to be an IronLog backup.');
    }
    if (['w', 'm', 's'].some(key => key in parsed && !Array.isArray(parsed[key]))) {
      throw new Error('The backup contains invalid log data.');
    }
    const previous = AppState;
    const imported = normalizeState(parsed);
    AppState = mergeTrainingStates(AppState, imported);
    const active = imported.a;
    if (!AppState.a && active && !AppState.s.some(session => workoutKey(session) === workoutKey(active))) {
      const start = new Date(active.start);
      active.exerciseIds ??= getTrainingSchedule(imported, start)?.[1] || [];
      active.x = getWorkoutMods(imported, active, start);
      AppState.a = active;
    }
    if (!saveState()) {
      AppState = previous;
      throw new Error('The backup could not be saved on this device.');
    }
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

/**
 * Export completed workouts as CSV
 */
export function exportWorkoutsCsv(exercisesDict) {
  if (!AppState.s || !AppState.s.length) {
    return false;
  }

  const rows = [['Date', 'Workout', 'Duration (min)', 'Exercise', 'Weight (kg)', 'Weight (lbs)', 'Reps', 'Set type', 'Workout notes']];
  for (const session of AppState.s) {
    const duration = session.end && session.start ? Math.max(0, Math.round((session.end - session.start) / 60000)) : '';
    for (const set of session.sets) {
      const exName = exercisesDict[set.ex]?.name || set.ex;
      rows.push([session.d, session.n, duration, exName, set.w, +(set.w * 2.20462).toFixed(1), set.r,
        set.type === 'warmup' ? 'Warm-up' : 'Working', session.notes || '']);
    }
  }
  const csv = rows.map(row => row.map(value => {
    if (typeof value !== 'string') return value;
    const safeText = /^\s*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : value;
    return '"' + safeText.replaceAll('"', '""') + '"';
  }).join(',')).join('\r\n');
  downloadStateFile(csv, 'text/csv;charset=utf-8', `ironlog-workouts-${getTodayDate()}.csv`);
  return true;
}
