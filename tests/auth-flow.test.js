const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const base = 'https://salmandev2607.github.io/ironlog-app/';
const sdk = {};
const session = new Map();
global.sessionStorage = {
  setItem: (key, value) => session.set(key, value), getItem: key => session.get(key) ?? null,
  removeItem: key => session.delete(key)
};
let cloud;
global.window = { location: new URL(base), history: { replaceState(_, __, href) { window.location = new URL(href); } } };
beforeEach(async () => {
  ({ cloud } = await import('../js/firebase.js'));
  window.location = new URL(base);
  session.clear();
  cloud.ensureClient = async () => ({ auth: {}, authSDK: sdk });
  sdk.verifyPasswordResetCode = async () => 'fixture@example.test';
  sdk.confirmPasswordReset = async () => {};
});
const visit = query => { window.location = new URL(base + query); return cloud.handleRecoveryRedirect(); };

test('a regular URL never starts account recovery', async () => {
  assert.deepEqual(await visit('?tab=progress'), { isRecovery: false, error: null });
  assert.equal(window.location.href, base + '?tab=progress');
});
test('password reset email points back to the hosted subdirectory without query or fragment', async () => {
  window.location = new URL(base + 'index.html?tab=progress#private');
  sdk.sendPasswordResetEmail = async (_, email, opts) => {
    assert.equal(opts.url, base);
    assert.equal(email, 'fixture@example.test');
  };
  await cloud.resetPasswordForEmail('fixture@example.test');
});
test('reset link is scrubbed before verification and accepted only once', async () => {
  sdk.verifyPasswordResetCode = async (_, code) => {
    assert.equal(window.location.href, base + '?tab=today');
    assert.equal(code, 'fixture');
    return 'fixture@example.test';
  };
  assert.equal((await visit('?tab=today&mode=resetPassword&oobCode=fixture&apiKey=unused&continueUrl=other')).isRecovery, true);
  assert.equal(await cloud.hasPendingRecovery(), true);
  await cloud.updatePassword('replaced');
  assert.equal(await cloud.hasPendingRecovery(), false);
  await assert.rejects(cloud.updatePassword('reused'), { code: 'auth/expired-action-code' });
});
test('old-provider session fragments never sign in or leak into the page URL', async () => {
  const r = await visit('#access_token=old&refresh_token=old&type=recovery');
  assert.equal(r.isRecovery, false);
  assert.match(r.error, /expired/);
  assert.equal(window.location.href, base);
});
test('declining OAuth returns an actionable message and cleans up', async () => {
  assert.match((await visit('#error=access_denied')).error, /declined/);
  assert.equal(window.location.href, base);
});
test('missing, incorrect and expired recovery codes cannot change a password', async () => {
  assert.equal((await visit('?mode=resetPassword')).isRecovery, false);
  assert.equal((await visit('?mode=verifyEmail&oobCode=bad')).isRecovery, false);
  sdk.verifyPasswordResetCode = async () => { throw { code: 'auth/invalid-action-code' }; };
  assert.match((await visit('?mode=resetPassword&oobCode=invalid')).error, /expired/);
  assert.equal(await cloud.hasPendingRecovery(), false);
  await assert.rejects(cloud.updatePassword('blocked'), { code: 'auth/expired-action-code' });
});
test('a failed reset can be retried without requesting another valid code', async () => {
  await visit('?mode=resetPassword&oobCode=fixture');
  sdk.confirmPasswordReset = async () => { throw { code: 'auth/weak-password' }; };
  await assert.rejects(cloud.updatePassword('short'), { code: 'auth/weak-password' });
  assert.equal(await cloud.hasPendingRecovery(), true);
  sdk.confirmPasswordReset = async () => {};
  await cloud.updatePassword('long-enough');
});
test('credential errors do not identify which part of login was incorrect', () => {
  const messages = ['auth/user-not-found','auth/invalid-credential','auth/wrong-password'].map(code => cloud.authErrorMessage({ code }));
  assert.equal(new Set(messages).size, 1);
  assert.match(messages[0], /incorrect/);
});
test('popup dismissal, blocked popups and network errors give recovery options', () => {
  assert.match(cloud.authErrorMessage({ code: 'auth/popup-closed-by-user' }), /cancelled/);
  assert.match(cloud.authErrorMessage({ code: 'auth/popup-blocked' }), /pop-ups/);
  assert.match(cloud.authErrorMessage(new Error('fetch failed')), /device/);
});
test('the standalone URL never starts a cloud session', () => {
  window.location = new URL('file:///standalone.html');
  assert.equal(cloud.supportsCloudAuth(), false);
});
test('no Google browser key is committed to the web modules', () => {
  const { readFileSync, readdirSync } = require('node:fs');
  const path = require('node:path');
  const dir = path.join(__dirname, '../js');
  for (const file of readdirSync(dir).filter(file => file.endsWith('.js'))) {
    const source = readFileSync(path.join(dir, file), 'utf8');
    assert.equal(/AIza[\w-]{35}/.test(source), false, file + ' contains a Google API key');
  }
});
test('saved sessions can be detected before fetching public settings, without reading credentials', () => {
  global.localStorage = { 'il': '{}', 'firebase:unrelated': 'anything' };
  try {
    assert.equal(cloud.hasSavedAuthSession(), false);
    Object.defineProperty(localStorage, 'firebase:authUser:test-key:[DEFAULT]', {
      enumerable: true, get() { throw Error('Credential contents must be read only by Firebase'); }
    });
    assert.equal(cloud.hasSavedAuthSession(), true);
  } finally { delete global.localStorage; }
});
test('web configuration rejects wrong projects and invalid keys, retries outages and drops unexpected fields', async t => {
  const { FIREBASE_WEB } = await import('../js/firebase-config.js');
  const { loadFirebaseSettings } = await import('../js/firebase.js?config-test');
  const good = { ...FIREBASE_WEB, apiKey: 'AIza' + 'x'.repeat(35) };
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }));
  await assert.rejects(loadFirebaseSettings(), /Unable to load/);
  for (const field of ['projectId', 'appId', 'authDomain', 'apiKey']) {
    fetchMock.mock.mockImplementation(async () => Response.json({ ...good, [field]: 'wrong' }));
    await assert.rejects(loadFirebaseSettings(), /Unexpected/);
  }
  const hosts = [];
  fetchMock.mock.mockImplementation(async (url, options) => {
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    hosts.push(new URL(url).hostname);
    if (hosts.length === 1) throw Error('Offline');
    return Response.json({ ...good, databaseURL: 'https://example.invalid/' });
  });
  assert.deepEqual(await loadFirebaseSettings(), good);
  assert.deepEqual(await loadFirebaseSettings(), good);
  assert.deepEqual(hosts, [good.authDomain, good.projectId + '.web.app']);
});
test('Google returns require same-tab state and nonce, scrub fragments and use Firebase verification once', async () => {
  const key = 'il.firebase.google-request';
  const request = { nonce: 'fixture', state: 'one-use', audience: 'test-client', expires: Date.now() + 30000 };
  const payload = { nonce: 'fixture', iss: 'https://accounts.google.com', aud: 'test-client' };
  const token = 'test.' + Buffer.from(JSON.stringify(payload)).toString('base64url') + '.test';
  const callback = '#state=one-use&id_token=' + token;
  let calls = 0;
  sdk.GoogleAuthProvider = { credential: value => ({ value }) };
  sdk.signInWithCredential = async (_, input) => {
    assert.equal(input.value, token);
    assert.equal(window.location.hash, '');
    calls++;
  };
  for (const change of [{ nonce: 'wrong' }, { audience: 'wrong' }, { state: 'wrong' }, { expires: 1 }]) {
    session.set(key, JSON.stringify({ ...request, ...change }));
    assert.match((await visit(callback)).error, /expired/);
    assert.equal(window.location.hash, '');
  }
  assert.equal(calls, 0);
  session.set(key, JSON.stringify(request));
  assert.equal((await visit(callback)).error, null);
  assert.match((await visit(callback)).error, /expired/);
  assert.equal(calls, 1);
});
test('Unicode history spans multiple chunks without losing a single byte', async () => {
  const { encodeFirebaseBackup, decodeFirebaseBackup } = await import('../js/firebase-backup.js');
  const state = { w: [], m: [], s: [{ notes: '👩🏿‍🦳🏋🏻‍♂️'.repeat(36000) }] };
  const [payload, ...rest] = encodeFirebaseBackup(state);
  assert.ok(rest.length);
  const header = { version: 1, revision: 2, count: rest.length + 1, payload };
  const pieces = rest.map((payload, i) => ({ index: i + 1, revision: 2, payload }));
  assert.deepEqual(decodeFirebaseBackup(header, pieces), state);
  assert.throws(() => decodeFirebaseBackup(header, []), /Incomplete/);
  pieces[0].revision = 1;
  assert.throws(() => decodeFirebaseBackup(header, pieces), /Incomplete/);
});
test('reject unknown backup versions, malformed logs and excessive sizes', async () => {
  const { encodeFirebaseBackup, decodeFirebaseBackup } = await import('../js/firebase-backup.js');
  assert.throws(() => decodeFirebaseBackup({ version: 2 }, []), /Unsupported/);
  assert.throws(() => decodeFirebaseBackup({ version: 1, revision: 1, count: 1, payload: '{}' }, []), /Invalid/);
  assert.throws(() => encodeFirebaseBackup({ text: 'x'.repeat(10000000) }), /large/);
});
