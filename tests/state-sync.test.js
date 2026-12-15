const assert = require('node:assert/strict');
const { beforeEach, test } = require('node:test');

const disk = new Map();
global.localStorage = {
  getItem: key => disk.get(key) ?? null,
  setItem: (key, value) => disk.set(key, String(value)),
  removeItem: key => disk.delete(key)
};

const stateModule = import('../js/state.js');
const syncModule = import('../js/sync.js');
beforeEach(async () => {
  disk.clear();
  (await stateModule).loadState();
});

test('legacy log migration keeps workout history, bodyweight sets, and partial measurements', async () => {
  const { loadState, parseWeightInput } = await stateModule;
  disk.set('il', JSON.stringify({
    s: [{ d: '2026-12-08', n: 'Pull', sets: [{ id: 'pu_pull', r: 8, w: 0, done: true }] }],
    m: [{ d: '2026-12-08', v: { arm: 36 } }],
    wu: 'stone'
  }));
  const state = loadState();
  assert.deepEqual(state.s[0].sets, [{ ex: 'pu_pull', r: 8, w: 0 }]);
  assert.equal(state.m[0].v.bicep, 36);
  assert.equal(state.wu, 'kg');
  assert.equal(parseWeightInput('0', 'kg', true), 0);
  assert.equal(parseWeightInput('0'), null);
  assert.equal(parseWeightInput('7kg'), null);
});

test('training can begin with a profile that has no age, height, or body-weight entry', async () => {
  const { getLatestWeight, getState, loadState, saveState, updateProjection } = await stateModule;
  getState().p = { g: 'o', a: null, h: null, w: null, o: 'gain', l: 'b', pri: [] };
  getState().m = [{ d: '2026-12-12', v: { chest: 95 } }];
  assert.equal(saveState(), true);

  const state = loadState();
  assert.equal(state.p.h, null);
  assert.equal(getLatestWeight(), null);
  assert.deepEqual(state.w, []);
  updateProjection();
  assert.equal(state.pr, null);

  state.w = [{ d: '2026-12-12', w: 70 }];
  updateProjection();
  assert.equal(getLatestWeight(), 70);
  assert.ok(state.pr.wt > 0);
});

test('first account claims a legacy log once and account changes isolate data', async () => {
  const { getState, saveState, switchLocalAccount, loadState } = await stateModule;
  getState().w.push({ d: '2026-12-08', w: 72 });
  saveState();
  switchLocalAccount('account-a');
  assert.equal(loadState().w.length, 1);
  switchLocalAccount(null);
  assert.deepEqual(getState().w, []);
  switchLocalAccount('account-b');
  assert.deepEqual(getState().w, []);
  switchLocalAccount('account-a');
  assert.equal(getState().w[0].w, 72);
});

test('concurrent-device sync preserves both logs and does not restore deleted weights', async () => {
  const { normalizeState, saveState, getState } = await stateModule;
  const { mergeStates } = await syncModule;
  const date = '2026-12-08';
  getState().w.push({ d: date, w: 72 });
  saveState();
  getState().w = [];
  saveState();
  const local = getState();
  local.s = [{ d: date, n: 'Pull A', start: 20, sets: [] }];
  local.a = { start: 30, sets: [] };
  const remote = normalizeState({
    w: [{ d: date, w: 72 }, { d: '2026-12-10', w: 71 }],
    s: [{ d: date, n: 'Push A', start: 10, sets: [] }],
    theme: 'light',
    hapticsEnabled: false
  });
  const merged = mergeStates(local, remote);
  assert.deepEqual(merged.w, [{ d: '2026-12-10', w: 71 }]);
  assert.equal(merged.s.length, 2);
  assert.equal(merged.a.start, 30);
  assert.equal(merged.theme, 'light');
  assert.equal(merged.hapticsEnabled, false);
});

test('one device adopting a tombstone forwards it to an older device', async () => {
  const { normalizeState } = await stateModule;
  const { mergeStates } = await syncModule;
  const clock = 'w:2026-12-08';
  const tombstone = normalizeState({ _sync: { [clock]: 100 } });
  const intermediate = mergeStates(normalizeState({}), tombstone);
  const old = normalizeState({ w: [{ d: '2026-12-08', w: 72 }] });
  assert.equal(intermediate._sync[clock], 100);
  assert.deepEqual(mergeStates(old, intermediate).w, []);
});

test('invalid backup arrays do not overwrite the existing log', async () => {
  const { getState, importStateJson } = await stateModule;
  getState().w = [{ d: '2026-12-08', w: 72 }];
  assert.equal(importStateJson('{"w":null}').success, false);
  assert.equal(getState().w[0].w, 72);
});

test('import preserves unfinished exercise edits while keeping the receiving day separate', async () => {
  const { getState, importStateJson, loadState } = await stateModule;
  const date = '2026-12-12';
  const mods = { d: date, add: ['bp'], rm: ['lt'], fo: ['cr'] };
  const original = { d: date, add: ['le'], rm: [], fo: [] };
  getState().x = original;
  const workout = { key: 'workout_active', start: 900, d: date, n: 'Pull', exerciseIds: ['lt', 'cr'], sets: [] };
  const backup = JSON.stringify({ a: workout, s: [], x: mods, m: [
    { d: date, v: { chest: 92 } }, { d: date, v: { waist: 80 } }
  ] });
  assert.equal(importStateJson(backup).success, true);
  const state = loadState();
  assert.deepEqual(state.a.x, mods);
  assert.deepEqual(state.x, original);
  assert.deepEqual(state.m, [{ d: date, v: { chest: 92, waist: 80 } }]);
  state.a = { ...workout, key: 'another_workout' };
  assert.equal(importStateJson(backup).success, true);
  assert.equal(getState().a.key, 'another_workout');
  getState().a = null;
  getState().s = [{ ...workout, sets: [{ ex: 'bp', r: 8, w: 20 }] }];
  assert.equal(importStateJson(backup).success, true);
  assert.equal(loadState().a, null);
  assert.equal(getState().s.length, 1);
});

test('failed storage writes leave sync clocks and pending cross-tab merges untouched', async context => {
  const { getState, saveState } = await stateModule;
  context.mock.method(console, 'error', () => {});
  const state = getState();
  assert.equal(saveState(), true);
  disk.set('il', JSON.stringify({ ...state, w: [{ d: '2026-12-15', w: 75 }] }));
  state.wu = 'lbs';
  const write = global.localStorage.setItem;
  global.localStorage.setItem = () => { throw new Error('Simulated quota failure'); };
  try {
    assert.equal(saveState(), false);
    assert.deepEqual(state._sync, {});
    assert.deepEqual(state.w, []);
  } finally {
    global.localStorage.setItem = write;
  }
  state.wu = 'kg';
  assert.equal(saveState(), true);
  assert.deepEqual(state.w, [{ d: '2026-12-15', w: 75 }]);
  assert.equal(state._sync.wu, undefined);
});

test('deleting a routine survives sync with an older device', async () => {
  const { getState, normalizeState, saveState } = await stateModule;
  const { mergeStates } = await syncModule;
  const id = 'routine_starter';
  const routine = { name: 'Starter', exerciseIds: ['bp', 'lt'] };
  getState().routines[id] = routine;
  assert.equal(saveState(), true);
  const old = normalizeState(JSON.parse(disk.get('il')));
  delete getState().routines[id];
  assert.equal(saveState(), true);
  const current = normalizeState(JSON.parse(disk.get('il')));
  assert.deepEqual(mergeStates(old, current).routines, {});
  assert.deepEqual(mergeStates(current, old).routines, {});
});

test('custom exercise video edits and removals sync with older devices', async () => {
  const { getState, loadState, normalizeState, saveState } = await stateModule;
  const { mergeStates } = await syncModule;
  const id = 'custom_video_test';
  const exercise = { name: 'Band row', primary: 'back' };
  const older = normalizeState({ customExercises: { [id]: exercise } });
  getState().customExercises[id] = { ...exercise, videoId: 'lJoozxC0Rns' };
  assert.equal(saveState(), true);
  const withVideo = structuredClone(loadState());
  assert.equal(mergeStates(older, withVideo).customExercises[id].videoId, 'lJoozxC0Rns');
  delete getState().customExercises[id].videoId;
  assert.equal(saveState(), true);
  const removed = loadState();
  assert.equal(mergeStates(withVideo, removed).customExercises[id].videoId, undefined);
  assert.equal(mergeStates(removed, withVideo).customExercises[id].name, exercise.name);
  assert.equal(normalizeState({ customExercises: { [id]: { ...exercise, videoId: '<script>' } } })
    .customExercises[id].videoId, undefined);
});

test('backup imports merge workouts, routine exercise ordering and notes into the current log', async () => {
  const { getState, importStateJson, normalizeState, saveState } = await stateModule;
  const workout = { d: '2026-12-06', n: 'Push A', start: 100, notes: 'Tempo felt good', sets: [{ ex: 'bp', w: 40, r: 8, type: 'warmup' }] };
  getState().w.push({ d: '2026-12-09', w: 78 });
  getState().s.push(workout);
  assert.equal(saveState(), true);
  assert.equal(importStateJson(JSON.stringify({
    w: [{ d: '2026-12-08', w: 77 }],
    routines: { routine_card: { name: 'Card', exerciseIds: ['lt', 'bp', 'lt'] } }
  })).success, true);
  const reloaded = normalizeState(JSON.parse(disk.get('il')));
  assert.deepEqual(reloaded.w.map(entry => entry.w), [77, 78]);
  assert.deepEqual(reloaded.s, [workout]);
  assert.deepEqual(reloaded.routines.routine_card.exerciseIds, ['lt', 'bp']);
});

test('stale tabs merge independent updates and protect an active workout from conflicting edits', async () => {
  const { getState, getStorageError, saveState } = await stateModule;
  getState().a = { start: 1234, sets: [] };
  assert.equal(saveState(), true);
  const otherTab = JSON.parse(disk.get('il'));
  otherTab.w.push({ d: '2026-12-06', w: 91 });
  disk.set('il', JSON.stringify(otherTab));
  getState().w.push({ d: '2026-12-07', w: 90 });
  assert.equal(saveState(), true);
  assert.deepEqual(getState().w.map(entry => entry.w), [91, 90]);

  const newer = JSON.parse(disk.get('il'));
  newer.a.sets.push({ ex: 'bp', w: 80, r: 10 });
  disk.set('il', JSON.stringify(newer));
  getState().a.sets.push({ ex: 'bp', w: 55, r: 8 });
  assert.equal(saveState(), false);
  assert.match(getStorageError(), /another tab/);
  assert.equal(JSON.parse(disk.get('il')).a.sets[0].w, 80);
});

test('training records and suggestions exclude warm-ups and distinguish bodyweight from loaded work', async () => {
  const { getExerciseProgress, getLatestExerciseSets, getScheduledWorkout } = await import('../js/exercises.js');
  const { normalizeState } = await stateModule;
  const sessions = [
    { d: '2026-12-05', n: 'Mixed', start: 100, sets: [{ ex: 'bp', w: 50, r: 10 }, { ex: 'bp', w: 45, r: 11 }, { ex: 'pu_pull', w: 0, r: 4 }] },
    { d: '2026-12-08', n: 'Pull A', start: 200, sets: [{ ex: 'bp', w: 100, r: 1, type: 'warmup' }, { ex: 'pu_pull', w: 0, r: 8 }] }
  ];
  const data = normalizeState({
    s: sessions, routines: { routine_upper: { name: 'Upper', exerciseIds: ['bp', 'lt'] } },
    ov: { d: '2026-12-10', r: 'routine_upper' }
  });
  assert.deepEqual(getScheduledWorkout(data, new Date(2026, 11, 10, 12)), ['Upper', ['bp', 'lt']]);
  const bench = getExerciseProgress('bp', data.s);
  assert.equal(bench.heaviest.w, 50);
  assert.equal(bench.estimatedMax.weight, 50 * (1 + 10 / 30));
  assert.equal(bench.history.length, 1);
  assert.equal(getExerciseProgress('pu_pull', data.s).mostBodyweightReps.r, 8);
  assert.equal(getLatestExerciseSets(['bp'], data.s).get('bp').sets.at(-1).w, 45);
});

test('plate calculator keeps the load symmetric and uses the fewest plates for the selected load', async () => {
  const { calculateBarbellLoad } = await import('../js/exercises.js');
  assert.deepEqual(calculateBarbellLoad(165, 45, 'lbs'), { total: 165, plates: [[35, 1], [25, 1]] });
  assert.deepEqual(calculateBarbellLoad(101, 20, 'kg'), { total: 100, plates: [[25, 1], [15, 1]] });
  assert.deepEqual(calculateBarbellLoad(20, 20, 'kg'), { total: 20, plates: [] });
  assert.equal(calculateBarbellLoad(10, 20, 'kg'), null);
});

test('paused and running rest timers can be reconstructed without starting a new countdown', async () => {
  const { resumeSavedRestTimer, getRestTimeRemaining, getRestTimerSnapshot, stopRestTimer } = await import('../js/timer.js');
  try {
    assert.equal(resumeSavedRestTimer({ pausedSeconds: 37 }), true);
    assert.equal(getRestTimeRemaining(), 37);
    assert.deepEqual(getRestTimerSnapshot(), { pausedSeconds: 37 });
    assert.equal(resumeSavedRestTimer({ deadline: Date.now() - 10 }), false);
    const deadline = Date.now() + 45000;
    assert.equal(resumeSavedRestTimer({ deadline }), true);
    assert.deepEqual(getRestTimerSnapshot(), { deadline });
  } finally {
    stopRestTimer();
  }
});

test('a sync scheduling exception cannot roll back a successful write', async context => {
  const { getState, getStorageError, loadState, saveState, setOnSaveListener } = await stateModule;
  const warning = context.mock.method(console, 'warn', () => {});
  setOnSaveListener(() => { throw new Error('Sync unavailable'); });
  try {
    getState().wu = 'lbs';
    assert.equal(saveState(), true);
    assert.equal(warning.mock.callCount(), 1);
    assert.equal(getStorageError(), null);
    assert.equal(loadState().wu, 'lbs');
  } finally {
    setOnSaveListener(null);
  }
});

test('saving an in-progress workout does not start cloud sync until that workout is completed', async () => {
  const { getState, saveState, setOnSaveListener } = await stateModule;
  let syncs = 0;
  setOnSaveListener(() => syncs++);
  try {
    getState().a = { start: 123, sets: [{ ex: 'bp', w: 40, r: 8 }] };
    assert.equal(saveState({ deviceOnly: true }), true);
    assert.equal(syncs, 0);
    getState().s.push({ d: '2026-12-10', n: 'Push', start: 123, sets: getState().a.sets });
    getState().a = null;
    assert.equal(saveState(), true);
    assert.equal(syncs, 1);
  } finally {
    setOnSaveListener(null);
  }
});

test('editing the date of a synced workout preserves its identity instead of adding a duplicate', async () => {
  const { getState, normalizeState, saveState, workoutKey } = await stateModule;
  const { mergeStates } = await syncModule;
  const workout = { d: '2026-12-02', n: 'Legacy', start: 1234, sets: [{ ex: 'bp', w: 50, r: 6 }] };
  getState().s.push(workout);
  assert.equal(saveState(), true);
  const old = normalizeState(JSON.parse(disk.get('il')));
  getState().s = [{ ...workout, key: workoutKey(workout), d: '2026-12-03', n: 'Corrected' }];
  assert.equal(saveState(), true);
  const newer = normalizeState(JSON.parse(disk.get('il')));
  const merged = mergeStates(old, newer);
  assert.equal(merged.s.length, 1);
  assert.equal(merged.s[0].d, '2026-12-03');
  assert.equal(merged.s[0].n, 'Corrected');
});

test('measurements entered separately on the same day merge without replacing another field', async () => {
  const { normalizeState, getState, saveState, mergeTrainingStates } = await stateModule;
  const date = '2026-12-08';
  const day = 'm:' + date;
  const initial = normalizeState({ m: [{ d: date, v: { chest: 90, waist: 80 } }] });
  disk.set('il', JSON.stringify(initial));
  (await stateModule).loadState();
  getState().m[0].v.chest = 92;
  assert.equal(saveState(), true);
  const mine = normalizeState(JSON.parse(disk.get('il')));
  const theirs = normalizeState({
    m: [{ d: date, v: { chest: 90, waist: 79, calf: 36 } }],
    _sync: { [day]: Date.now() + 50, [day + ':chest']: 1, [day + ':waist']: Date.now() + 50, [day + ':calf']: Date.now() + 50 }
  });
  assert.deepEqual(mergeTrainingStates(mine, theirs).m[0].v, { chest: 92, waist: 79, calf: 36 });
  assert.deepEqual(mergeTrainingStates(theirs, mine).m[0].v, { chest: 92, waist: 79, calf: 36 });
});

test('a partial check-in preserves the latest value for each measurement in projections', async () => {
  const { getLatestMeasurements, getMuscleScore } = await import('../js/exercises.js');
  const { getState, updateProjection } = await stateModule;
  const state = getState();
  state.p = { g: 'm', h: 178, w: 75, l: 'i', o: 'gain', pri: [] };
  state.m = [{ d: '2026-12-08', v: { chest: 93 } }, { d: '2026-12-10', v: { waist: 82 } }];
  assert.deepEqual(getLatestMeasurements(state), { waist: 82, chest: 93 });
  assert.ok(getMuscleScore('chest', state) > 0);
  updateProjection({ renewDate: true });
  assert.equal(state.pr.d, '2026-12-10');
  assert.ok(state.pr.e.chest > 93);
  assert.ok(state.pr.e.waist > 82);
});
