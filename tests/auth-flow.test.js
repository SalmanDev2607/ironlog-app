const assert = require('node:assert/strict');
const { beforeEach, test } = require('node:test');

const storage = new Map();
const session = new Map();
global.localStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: key => storage.delete(key)
};
global.sessionStorage = {
  getItem: key => session.get(key) ?? null,
  setItem: (key, value) => session.set(key, String(value)),
  removeItem: key => session.delete(key)
};

const base = 'https://salmandev2607.github.io/ironlog-app/';
const calls = [];
let result;
global.window = {
  location: new URL(base),
  history: { replaceState: (_, __, url) => { window.location = url; } },
  supabase: {
    createClient: (_, __, options) => {
      assert.equal(options.auth.detectSessionInUrl, false);
      assert.equal(options.auth.storageKey, 'sb-meioyarhiguhjlbjjlkx-auth-token');
      return { auth: {
        setSession: async tokens => { calls.push(tokens); return result; },
        exchangeCodeForSession: async code => { calls.push(code); return result; },
        getSession: async () => result,
        updateUser: async () => result,
        signUp: async data => { calls.push(data.options.emailRedirectTo); return result; },
        resetPasswordForEmail: async (_, options) => { calls.push(options.redirectTo); return result; }
      } };
    }
  }
};

const auth = import('../js/supabase.js');

beforeEach(() => {
  storage.clear();
  session.clear();
  calls.length = 0;
  window.location = new URL(base);
  result = { data: { session: { user: { id: 'test' } } }, error: null };
});

test('handles the actual implicit recovery callback once and removes URL credentials', async () => {
  const { handleRecoveryRedirect } = await auth;
  window.location = new URL('?tab=progress#access_token=access&refresh_token=refresh&type=recovery', base);
  assert.deepEqual(await handleRecoveryRedirect(), { isRecovery: true, error: null });
  assert.equal(window.location.href, base + '?tab=progress');
  assert.deepEqual(calls, [{ access_token: 'access', refresh_token: 'refresh' }]);
});

test('handles the PKCE recovery callback when marked by an existing request', async () => {
  const { handleRecoveryRedirect } = await auth;
  storage.set('il_awaiting_password_reset', 'true');
  assert.deepEqual(await handleRecoveryRedirect(new URL('?code=code', base)), { isRecovery: true, error: null });
  assert.deepEqual(calls, ['code']);
  assert.equal(storage.has('il_awaiting_password_reset'), false);
});

test('a signup link stays a signup link when a password reset was previously requested', async () => {
  const { handleRecoveryRedirect } = await auth;
  storage.set('il_awaiting_password_reset', 'true');
  const loc = new URL('#access_token=access&refresh_token=refresh&type=signup', base);
  assert.deepEqual(await handleRecoveryRedirect(loc), { isRecovery: false, error: null });
  assert.equal(calls.length, 1);
});

test('a clean URL leaves the client alone', async () => {
  const { handleRecoveryRedirect } = await auth;
  assert.deepEqual(await handleRecoveryRedirect(), { isRecovery: false, error: null });
  assert.deepEqual(calls, []);
});

test('recognizes a declined Google sign-in and clears its callback', async () => {
  const { handleRecoveryRedirect } = await auth;
  window.location = new URL('?tab=today#error=access_denied&error_description=User+denied+access', base);
  assert.deepEqual(await handleRecoveryRedirect(), {
    isRecovery: false,
    error: 'Sign-in was declined. Try Google again or sign in with email.'
  });
  assert.equal(window.location.href, base + '?tab=today');
  assert.deepEqual(calls, []);
});

test('Supabase session errors and missing sessions do not open the password form', async () => {
  const { handleRecoveryRedirect } = await auth;
  const loc = new URL('#access_token=access&refresh_token=refresh&type=recovery', base);
  result = { data: { session: null }, error: new Error('Link expired') };
  assert.deepEqual(await handleRecoveryRedirect(loc), { isRecovery: false, error: 'Link expired' });
  result = { data: { session: null }, error: null };
  assert.match((await handleRecoveryRedirect(loc)).error, /incomplete or expired/);
});

test('error descriptions are decoded once and sensitive callback fragments are cleared', async () => {
  const { handleRecoveryRedirect } = await auth;
  storage.set('il_awaiting_password_reset', 'true');
  window.location = new URL('#error=access_denied&error_description=Link+100%25+expired', base);
  assert.deepEqual(await handleRecoveryRedirect(), { isRecovery: false, error: 'Link 100% expired' });
  assert.equal(window.location.href, base);
  assert.equal(storage.has('il_awaiting_password_reset'), false);
});

test('signup and password reset use the same canonical Pages URL', async () => {
  const { signUpWithEmail, resetPasswordForEmail } = await auth;
  window.location = new URL('index.html?tab=today', base);
  await signUpWithEmail('user@example.test', 'test-password');
  await resetPasswordForEmail('user@example.test');
  assert.deepEqual(calls, [base, base]);
});

test('a verified reset can be reopened after navigation and is cleared after updating the password', async () => {
  const { handleRecoveryRedirect, hasPendingRecovery, updatePassword } = await auth;
  assert.equal(await hasPendingRecovery(), false);
  window.location = new URL('#access_token=access&refresh_token=refresh&type=recovery', base);
  await handleRecoveryRedirect();
  assert.equal(window.location.href, base);
  assert.equal(await hasPendingRecovery(), true);
  await updatePassword('new-test-password');
  assert.equal(await hasPendingRecovery(), false);
});

test('an expired recovery or a different signed-in user cannot resume the reset prompt', async () => {
  const { hasPendingRecovery } = await auth;
  session.set('il.recovery-session', JSON.stringify({ userId: 'test', expiresAt: Date.now() - 1 }));
  assert.equal(await hasPendingRecovery(), false);
  session.set('il.recovery-session', JSON.stringify({ userId: 'other', expiresAt: Date.now() + 10000 }));
  assert.equal(await hasPendingRecovery(), false);
});
