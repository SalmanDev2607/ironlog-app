// IronLog Supabase Client & Authentication Service

const CONFIG_STORAGE_KEY = 'il_supabase_config';

// Default Supabase project configuration (can be updated via UI settings or here)
export const DEFAULT_SUPABASE_CONFIG = {
  url: 'https://meioyarhiguhjlbjjlkx.supabase.co',
  projectRef: 'meioyarhiguhjlbjjlkx',
  anonKey: 'sb_publishable_au1YcfxlMUhs2Gc6fFm32Q_rE3eO2Rq'
};

let supabaseClient = null;
let pendingClient = null;
const RESET_REQUEST_KEY = 'il_awaiting_password_reset';
const RECOVERY_SESSION_KEY = 'il.recovery-session';

export function getSupabaseConfig() {
  try {
    const stored = JSON.parse(localStorage.getItem(CONFIG_STORAGE_KEY));
    if (stored?.url && stored?.anonKey) return stored;
  } catch (err) {
    console.warn('Failed to read Supabase settings:', err);
  }
  return { ...DEFAULT_SUPABASE_CONFIG };
}

export function setSupabaseConfig(url, anonKey) {
  const cleanUrl = url.trim().replace(/\/+$/, '');
  const cleanKey = anonKey.trim();
  if (cleanUrl && cleanKey) {
    if (!isProjectOrigin(cleanUrl)) throw new Error('Enter an HTTPS project URL or a local development URL.');
    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify({ url: cleanUrl, anonKey: cleanKey }));
  } else if (!cleanUrl && !cleanKey) {
    localStorage.removeItem(CONFIG_STORAGE_KEY);
  } else {
    throw new Error('Enter both a project URL and a publishable key.');
  }
}

function isProjectOrigin(value) {
  try {
    const url = new URL(value);
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    return url.pathname === '/' && !url.search && !url.hash && !url.username && !url.password &&
      (url.protocol === 'https:' || (url.protocol === 'http:' && loopback));
  } catch {
    return false;
  }
}

export function isSupabaseConfigured() {
  const cfg = getSupabaseConfig();
  return Boolean(cfg.anonKey && isProjectOrigin(cfg.url));
}

export function supportsCloudAuth() {
  return typeof window !== 'undefined' && ['http:', 'https:'].includes(window.location.protocol);
}

function authStorageKey(config = getSupabaseConfig()) {
  const project = config.projectRef || new URL(config.url).hostname.split('.')[0];
  return `sb-${project}-auth-token`;
}

export function hasSavedAuthSession() {
  try {
    return Boolean(localStorage.getItem(authStorageKey()));
  } catch {
    return false;
  }
}

export function getClient() {
  if (supabaseClient || !supportsCloudAuth()) return supabaseClient;
  const sdk = window.supabase;
  if (!sdk?.createClient || !isSupabaseConfigured()) return null;
  const config = getSupabaseConfig();
  const { url, anonKey } = config;
  supabaseClient = sdk.createClient(url, anonKey, {
    auth: {
      persistSession: true,
      storageKey: authStorageKey(config),
      autoRefreshToken: true,
      detectSessionInUrl: false,
      flowType: 'implicit'
    },
    global: {
      fetch(input, init = {}) {
        if (!AbortSignal.timeout || !AbortSignal.any) return fetch(input, init);
        const timeout = AbortSignal.timeout(10000);
        const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
        return fetch(input, { ...init, signal });
      }
    }
  });
  return supabaseClient;
}

export async function ensureClient() {
  if (!supportsCloudAuth()) throw new Error('Open the hosted app to sign in and sync.');
  if (navigator.onLine === false) throw new Error('You’re offline. Reconnect to sign in, or keep training on this device.');
  const existing = getClient();
  if (existing) return existing;

  if (!pendingClient) {
    pendingClient = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
      const timeout = setTimeout(() => {
        script.remove();
        reject(new Error('Could not load sign-in. Try again or continue on this device.'));
      }, 8000);
      script.onload = () => {
        clearTimeout(timeout);
        try {
          const client = getClient();
          if (!client) throw new Error('Sign-in could not start. Check the cloud settings.');
          resolve(client);
        } catch (err) {
          reject(err);
        }
      };
      script.onerror = () => {
        clearTimeout(timeout);
        script.remove();
        reject(new Error('Could not load sign-in. Try again or continue on this device.'));
      };
      document.head.append(script);
    }).finally(() => { pendingClient = null; });
  }
  return pendingClient;
}

function getAuthRedirectUrl() {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.pathname = url.pathname.replace(/\/index\.html$/, '/');
  return url.href;
}

export function authErrorMessage(error) {
  if (error?.name === 'AuthRetryableFetchError' || error?.name === 'TimeoutError' ||
      /fetch|network|timeout|timed out/i.test(error?.message || '')) {
    return 'IronLog couldn’t reach sign-in. Try another network, such as mobile data instead of Wi-Fi, and try again. You can still train on this device.';
  }
  return error?.message || 'Sign-in could not be completed. Please try again.';
}

/**
 * Signs up a user with email and password
 */
export async function signUpWithEmail(email, password) {
  const client = await ensureClient();
  const { data, error } = await client.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: getAuthRedirectUrl() }
  });
  
  if (error) throw error;
  return data;
}

/**
 * Signs in with email and password
 */
export async function signInWithEmail(email, password) {
  const client = await ensureClient();
  const { data, error } = await client.auth.signInWithPassword({
    email,
    password
  });
  
  if (error) throw error;
  return data;
}

/**
 * Initiates Google OAuth Sign-in flow
 */
export async function signInWithGoogle() {
  const client = await ensureClient();
  const { url, anonKey } = getSupabaseConfig();
  const response = await fetch(`${url}/auth/v1/settings`, {
    headers: { apikey: anonKey },
    signal: AbortSignal.timeout?.(8000)
  });
  if (!response.ok) throw new Error('Cloud sign-in is temporarily unavailable. Try again later.');
  const settings = await response.json();
  if (settings.external?.google === false) throw new Error('Google sign-in is unavailable. Try signing in by email.');
  const { data, error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: getAuthRedirectUrl() }
  });
  if (error) throw error;
  return data;
}

export async function signOutUser() {
  const client = getClient();
  let error;
  if (client && navigator.onLine !== false) {
    ({ error } = await client.auth.signOut({ scope: 'local' }));
    if (error && error.name !== 'AuthRetryableFetchError') throw error;
    if (!error) {
      sessionStorage.removeItem(RECOVERY_SESSION_KEY);
      return;
    }
  }
  // Revoke the browser's copy even when the server cannot end the session.
  await client?.auth.stopAutoRefresh();
  localStorage.removeItem(authStorageKey());
  sessionStorage.removeItem(RECOVERY_SESSION_KEY);
  supabaseClient = null;
}

export async function hasPendingRecovery() {
  try {
    const pending = JSON.parse(sessionStorage.getItem(RECOVERY_SESSION_KEY));
    if (!pending) return false;
    if (pending.expiresAt > Date.now()) {
      const client = await ensureClient();
      const { data } = await client.auth.getSession();
      if (data?.session?.user?.id === pending.userId) return true;
    }
    sessionStorage.removeItem(RECOVERY_SESSION_KEY);
  } catch (err) {
    console.warn('Could not resume password recovery:', err.message);
  }
  return false;
}

export async function handleRecoveryRedirect(customLocation) {
  const url = new URL((customLocation || window.location).href);
  const hash = new URLSearchParams(url.hash.slice(1));
  const type = hash.get('type') || url.searchParams.get('type');
  const accessToken = hash.get('access_token');
  const refreshToken = hash.get('refresh_token');
  const code = url.searchParams.get('code');
  const errorDescription = hash.get('error_description') || url.searchParams.get('error_description');
  const error = hash.get('error') || url.searchParams.get('error');
  const awaitingReset = localStorage.getItem(RESET_REQUEST_KEY) === 'true';
  const declined = error === 'access_denied' && !awaitingReset && type !== 'recovery' &&
    (!errorDescription || /cancel|declin|user denied/i.test(errorDescription));
  const callbackError = declined
    ? 'Sign-in was declined. Try Google again or sign in with email.'
    : errorDescription || error;
  const isRecovery = type === 'recovery' || (!type && awaitingReset && Boolean(code));
  if (!isRecovery && !accessToken && !code && !callbackError) return { isRecovery: false, error: null };

  if (!customLocation) {
    for (const key of ['code', 'type', 'error', 'error_code', 'error_description']) url.searchParams.delete(key);
    url.hash = '';
    window.history.replaceState(null, '', url);
  }
  if (isRecovery || callbackError) localStorage.removeItem(RESET_REQUEST_KEY);
  if (callbackError) return { isRecovery: false, error: callbackError };

  try {
    const client = await ensureClient();
    const result = accessToken && refreshToken
      ? await client.auth.setSession({ access_token: accessToken, refresh_token: refreshToken })
      : code ? await client.auth.exchangeCodeForSession(code) : null;
    if (result?.error) throw result.error;
    if (!result?.data?.session) throw new Error('This account link is incomplete or expired. Request a new link.');
    if (isRecovery && typeof sessionStorage !== 'undefined') {
      const userId = result.data.session.user?.id;
      sessionStorage.setItem(RECOVERY_SESSION_KEY, JSON.stringify({ userId, expiresAt: Date.now() + 15 * 60 * 1000 }));
    }
    return { isRecovery, error: null };
  } catch (err) {
    return { isRecovery: false, error: authErrorMessage(err) };
  }
}

/**
 * Sends a password reset email with a link back to the app
 */
export async function resetPasswordForEmail(email) {
  const client = await ensureClient();
  const redirectTo = getAuthRedirectUrl();
  const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
  if (error) throw error;
}

/**
 * Updates the authenticated user's password (called after clicking reset link)
 */
export async function updatePassword(newPassword) {
  const client = await ensureClient();
  // Verify session exists before attempting update
  const { data: { session } } = await client.auth.getSession();
  if (!session) {
    throw new Error('Auth session missing! Please click the reset link from your email again.');
  }
  const { error } = await client.auth.updateUser({ password: newPassword });
  if (error) throw error;
  sessionStorage.removeItem(RECOVERY_SESSION_KEY);
}
