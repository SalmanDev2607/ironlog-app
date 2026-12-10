// IronLog State Management & Persistence

import { MEASUREMENT_KEYS, MUSCLE_GROUPS, MUSCLE_TO_MEASUREMENT, getMuscleScore, getLocalDate } from './exercises.js';

const STORAGE_KEY = 'il';
const ACCOUNT_KEY = 'il.local-account';

export const DEFAULT_STATE = {
  p: null, // Profile: { g: 'm', a: 28, h: 178, w: 75, o: 'gain', l: 'i', pri: [] }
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
  _sync: {}
};

let AppState = structuredClone(DEFAULT_STATE);
let savedState = structuredClone(DEFAULT_STATE);
let localAccount = null;
let onSaveListener = null;

export const SYNC_FIELDS = ['p', 'u', 'wu', 'theme', 'restTimerDuration', 'soundEnabled', 'hapticsEnabled', 'pr', 'c'];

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

function cleanWorkout(workout) {
  if (!isRecord(workout) || !positiveNumber(workout.start) || !Array.isArray(workout.sets)) return null;
  const sets = workout.sets.flatMap(set => {
    const ex = set?.ex || set?.id;
    if (typeof ex !== 'string' || !Number.isFinite(set.w) || set.w < 0 ||
        !Number.isInteger(set.r) || set.r < 1 || set.done === false) return [];
    return [{ ex, w: set.w, r: set.r }];
  });
  return { ...workout, sets };
}

export function normalizeState(raw) {
  const state = structuredClone(DEFAULT_STATE);
  if (!isRecord(raw)) return state;
  if (isRecord(raw.p) && positiveNumber(raw.p.h) && positiveNumber(raw.p.w)) {
    state.p = { ...raw.p, pri: Array.isArray(raw.p.pri) ? raw.p.pri.filter(m => MUSCLE_GROUPS.includes(m)) : [] };
  }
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
        if (Object.keys(values).length) entries.set(entry.d, { d: entry.d, v: values });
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
  if (isRecord(raw.pr) && isRecord(raw.pr.e) && positiveNumber(raw.pr.wt)) state.pr = raw.pr;
  if (isRecord(raw.c) && isRecord(raw.c.pred) && isRecord(raw.c.act) && positiveNumber(raw.c.wp) && positiveNumber(raw.c.wa)) state.c = raw.c;
  if (validDate(raw.ov?.d) && Number.isInteger(raw.ov.i)) state.ov = raw.ov;
  if (validDate(raw.x?.d)) {
    state.x = { d: raw.x.d };
    for (const key of ['rm', 'add', 'fo']) state.x[key] = cleanExerciseIds(raw.x[key]) || [];
  }
  if (state.a) state.a.exerciseIds = cleanExerciseIds(state.a.exerciseIds);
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
    }
  }
  if (isRecord(raw._sync)) {
    state._sync = Object.fromEntries(Object.entries(raw._sync).filter(([key, time]) =>
      positiveNumber(time) && (SYNC_FIELDS.includes(key) || /^[wm]:\d{4}-\d{2}-\d{2}$/.test(key))));
  }
  return state;
}

function isExerciseId(id) {
  return typeof id === 'string' && /^[a-z0-9_]+$/i.test(id) && !Object.hasOwn(Object.prototype, id);
}

function cleanExerciseIds(ids) {
  return Array.isArray(ids) ? ids.filter(isExerciseId) : undefined;
}

export function workoutKey(workout) {
  return `${workout.d}_${workout.start || workout.n}`;
}

export function compareWorkouts(a, b) {
  return a.d.localeCompare(b.d) || (a.start || 0) - (b.start || 0);
}

function stateStorageKey(account) {
  return account ? `${STORAGE_KEY}.account.${account}` : STORAGE_KEY;
}

function readSavedState(account) {
  return normalizeState(JSON.parse(localStorage.getItem(stateStorageKey(account))));
}

export function loadState() {
  try {
    localAccount = localStorage.getItem(ACCOUNT_KEY);
    AppState = readSavedState(localAccount);
  } catch (err) {
    console.error('Failed to load IronLog data:', err);
    AppState = structuredClone(DEFAULT_STATE);
  }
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

function stampLocalChanges() {
  const now = Date.now();
  const stamp = key => {
    AppState._sync[key] = Math.max(now, (AppState._sync[key] || 0) + 1);
  };
  for (const key of SYNC_FIELDS) {
    if (JSON.stringify(AppState[key]) !== JSON.stringify(savedState[key])) stamp(key);
  }
  for (const key of ['w', 'm']) {
    const previous = new Map(savedState[key].map(entry => [entry.d, JSON.stringify(entry)]));
    for (const entry of AppState[key]) {
      if (previous.get(entry.d) !== JSON.stringify(entry)) stamp(`${key}:${entry.d}`);
      previous.delete(entry.d);
    }
    for (const date of previous.keys()) stamp(`${key}:${date}`);
  }
}

export function saveState({ fromCloud = false } = {}) {
  try {
    if (!fromCloud) stampLocalChanges();
    localStorage.setItem(stateStorageKey(localAccount), JSON.stringify(AppState));
    savedState = structuredClone(AppState);
    if (!fromCloud) onSaveListener?.();
    return true;
  } catch (err) {
    console.error('Failed to save IronLog data:', err);
    return false;
  }
}

export function replaceSyncedState(state) {
  AppState = state;
  return saveState({ fromCloud: true });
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
  return AppState.p ? AppState.p.w : 70;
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
  const lastM = AppState.m[AppState.m.length - 1].v;
  if (!lastM) return;

  const baseGainRates = { b: 0.006, i: 0.003, a: 0.0015 };
  const rate = (baseGainRates[AppState.p.l] || 0.003) * (AppState.p.o === 'lose' ? 0.5 : 1.0);

  const expected = {};
  MEASUREMENT_KEYS.forEach(k => {
    if (!positiveNumber(lastM[k])) return;
    const muscle = MUSCLE_GROUPS.find(m => MUSCLE_TO_MEASUREMENT[m] === k);
    const score = muscle ? getMuscleScore(muscle, AppState) : 1;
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

  const currentW = getLatestWeight();
  AppState.pr = {
    d: renewDate ? getTodayDate() : (AppState.pr?.d || getTodayDate()),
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
    AppState = normalizeState(parsed);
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

  const rows = [['Date', 'Workout', 'Duration (min)', 'Exercise', 'Weight (kg)', 'Weight (lbs)', 'Reps']];
  for (const session of AppState.s) {
    const duration = session.end && session.start ? Math.max(0, Math.round((session.end - session.start) / 60000)) : '';
    for (const set of session.sets) {
      const exName = exercisesDict[set.ex]?.name || set.ex;
      rows.push([session.d, session.n, duration, exName, set.w, +(set.w * 2.20462).toFixed(1), set.r]);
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
