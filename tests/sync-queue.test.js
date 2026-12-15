const assert = require('node:assert/strict');
const { test } = require('node:test');

test('refreshes requested during an active sync wait for one fresh cloud read', async () => {
  const disk = new Map();
  global.localStorage = {
    getItem: key => disk.get(key) ?? null,
    setItem: (key, value) => disk.set(key, value),
    removeItem: key => disk.delete(key)
  };
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
  global.document = { addEventListener() {} };
  let finishFirstRead;
  let startFirstRead;
  const firstRead = new Promise(resolve => { finishFirstRead = resolve; });
  const initialStarted = new Promise(resolve => { startFirstRead = resolve; });
  let getCount = 0;
  let subscribed;
  const remote = {
    state: { w: [{ d: '2026-12-08', w: 76 }, { d: '2026-12-09', w: 75 }] },
    revision: 2
  };
  const client = {
    listen(callback) { subscribed = callback; return { unsubscribe() {} }; },
    backup: {
      async read() {
        getCount++;
        if (getCount === 1) {
          startFirstRead();
          return firstRead;
        }
        return remote;
      },
      async write() { return true; }
    }
  };
  global.window = { location: new URL('https://example.test/'), addEventListener() {} };
  const { cloud } = await import('../js/firebase.js');
  cloud.ensureClient = async () => client;
  cloud.getClient = () => client;
  const { getState, loadState } = await import('../js/state.js');
  const { initSync, connectSync, pullFromCloud, disconnectSync } = await import('../js/sync.js');
  loadState();
  initSync();
  await connectSync();
  subscribed({ id: 'sync-test-user' });
  await initialStarted;

  const refreshOne = pullFromCloud();
  const refreshTwo = pullFromCloud();
  finishFirstRead({
    state: { w: remote.state.w.slice(0, 1) }, revision: 1
  });
  assert.deepEqual(await Promise.all([refreshOne, refreshTwo]), [true, true]);
  assert.equal(getCount, 2);
  assert.deepEqual(getState().w, remote.state.w);
  disconnectSync();
});
