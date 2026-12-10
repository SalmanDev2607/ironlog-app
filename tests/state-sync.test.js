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
