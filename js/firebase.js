import { FIREBASE_WEB } from './firebase-config.js';
import { firebaseBackupStore } from './firebase-backup.js';

const FIREBASE_SDK = './vendor/firebase-13.5.1/';
let firebaseClient = null;
let firebaseLoading = null;
let firebaseSettings = null;
let firebaseRecovery = null;
const GOOGLE_REQUEST = 'il.firebase.google-request';

// Only the Firebase Web configuration is public. Fetch it from this project's
// Hosting sites on demand, never from an account link or a user-supplied URL.
export async function loadFirebaseSettings() {
  if (FIREBASE_WEB.projectId === 'demo-ironlog') {
    if (!['localhost', '127.0.0.1'].includes(window.location.hostname)) {
      throw new Error('Local emulator configuration cannot be used on the hosted app.');
    }
    return FIREBASE_WEB;
  }
  if (firebaseSettings) return firebaseSettings;
  for (const domain of [FIREBASE_WEB.authDomain, FIREBASE_WEB.projectId + '.web.app']) {
    let response;
    try {
      response = await fetch('https://' + domain + '/web-config.json', {
        credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout?.(4500)
      });
    } catch { continue; }
    if (!response.ok) continue;
    const settings = await response.json();
    if (settings.projectId !== FIREBASE_WEB.projectId || settings.appId !== FIREBASE_WEB.appId ||
        settings.authDomain !== FIREBASE_WEB.authDomain || !/^AIza[\w-]{35}$/.test(settings.apiKey)) {
      throw new Error('Unexpected Firebase web configuration');
    }
    firebaseSettings = Object.freeze({ ...FIREBASE_WEB, apiKey: settings.apiKey });
    return firebaseSettings;
  }
  throw new Error('Unable to load the Firebase web configuration');
}

// The published site is on a different domain from Firebase Hosting. A top-level
// redirect avoids popup blocking and third-party iframe storage restrictions.
async function startGoogleRedirect() {
  const settings = await loadFirebaseSettings();
  const redirect = new URL('./', window.location.href).href;
  const nonce = crypto.randomUUID();
  const result = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:createAuthUri?key=' + settings.apiKey, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ providerId: 'google.com', continueUri: redirect,
      customParameter: { prompt: 'select_account', nonce } }),
    signal: AbortSignal.timeout?.(10000)
  });
  if (!result.ok) throw new Error('Unable to reach Google sign-in');
  const provider = new URL((await result.json()).authUri);
  const params = provider.searchParams;
  if (provider.origin !== 'https://accounts.google.com' || params.get('redirect_uri') !== redirect ||
      params.get('response_type') !== 'id_token' || params.get('nonce') !== nonce ||
      !params.get('state') || !params.get('client_id')) throw new Error('Unexpected authorization parameters');
  sessionStorage.setItem(GOOGLE_REQUEST, JSON.stringify({
    nonce, state: params.get('state'), audience: params.get('client_id'), expires: Date.now() + 10 * 60 * 1000
  }));
  window.location.assign(provider.href);
}

async function finishGoogleRedirect(token, state, backend) {
  const pending = sessionStorage.getItem(GOOGLE_REQUEST);
  sessionStorage.removeItem(GOOGLE_REQUEST);
  try {
    const request = JSON.parse(pending);
    if (!request || !state || request.state !== state || !(Date.now() < request.expires)) throw new Error();
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(atob(part));
    if (!request.nonce || claims.nonce !== request.nonce || claims.aud !== request.audience ||
        !['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss)) throw new Error();
  } catch {
    return { isRecovery: false, error: 'Google sign-in expired or came from another tab. Please sign in again.' };
  }
  try {
    // Only Firebase can authenticate this credential. Never trust decoded claims
    // for identity, permissions, or selecting a local log.
    const { auth, authSDK } = await backend.ensureClient();
    await authSDK.signInWithCredential(auth, authSDK.GoogleAuthProvider.credential(token));
    return { isRecovery: false, error: null };
  } catch (err) {
    return { isRecovery: false, error: firebaseErrorMessage(err) };
  }
}

export function firebaseErrorMessage(error) {
  switch (error?.code) {
    case 'auth/email-already-in-use': return 'This email already has an account. Sign in or reset your password.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found': return 'The email or password is incorrect. Check both or reset your password.';
    case 'auth/invalid-email': return 'Enter a valid email address.';
    case 'auth/weak-password': return 'Choose a stronger password with at least 6 characters.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request': return 'Google sign-in was cancelled. You can try again.';
    case 'auth/popup-blocked': return 'Allow pop-ups for IronLog to continue with Google, or sign in by email.';
    case 'auth/invalid-action-code':
    case 'auth/expired-action-code': return 'This reset link has expired or was already used. Request a new one.';
    case 'auth/too-many-requests': return 'Too many attempts. Wait a few minutes, then try again.';
    case 'auth/account-exists-with-different-credential': return 'Use the sign-in method you already use for this email.';
    case 'auth/user-disabled': return 'This account is disabled. Contact IronLog support.';
    case 'auth/operation-not-allowed':
    case 'auth/unauthorized-domain': return 'This sign-in method is unavailable. Try another sign-in method.';
    default: return 'IronLog couldn’t reach sign-in. Check your connection and try again. You can still train on this device.';
  }
}

function firebaseSessionKey() {
  const apiKey = firebaseSettings?.apiKey || FIREBASE_WEB.apiKey;
  return apiKey ? 'firebase:authUser:' + apiKey + ':[DEFAULT]' : null;
}

async function openFirebase() {
  const emulator = FIREBASE_WEB.projectId === 'demo-ironlog';
  const [settings, appSDK, authSDK, dbSDK] = await Promise.all([
    loadFirebaseSettings(),
    import(FIREBASE_SDK + 'firebase-app.js'),
    import(FIREBASE_SDK + 'firebase-auth.js'),
    import(FIREBASE_SDK + 'firebase-firestore-lite.js')
  ]);
  const app = appSDK.initializeApp(settings);
  const auth = authSDK.initializeAuth(app, {
    persistence: authSDK.browserLocalPersistence,
    ...(emulator ? { popupRedirectResolver: authSDK.browserPopupRedirectResolver } : {})
  });
  const db = dbSDK.getFirestore(app);
  if (emulator) {
    authSDK.connectAuthEmulator(auth, 'http://127.0.0.1:19099', { disableWarnings: true });
    dbSDK.connectFirestoreEmulator(db, '127.0.0.1', 18080);
  }
  await auth.authStateReady();
  const backup = firebaseBackupStore(db, dbSDK, auth);
  return {
    auth, authSDK, backup,
    listen(next) {
      let generation = 0;
      const unsubscribe = authSDK.onAuthStateChanged(auth, async user => {
        const current = ++generation;
        if (!user) return next(null);
        const token = await user.getIdTokenResult().catch(() => null);
        if (generation !== current || auth.currentUser?.uid !== user.uid) return;
        next({ id: user.uid, email: user.email, app_metadata: { role: token?.claims?.admin === true ? 'admin' : 'user' } });
      });
      return { unsubscribe() { generation++; unsubscribe(); } };
    },
    async searchKnowledge(vector, model, topK) {
      if (!auth.currentUser) return [];
      const source = dbSDK.query(dbSDK.collection(db, 'knowledge'), dbSDK.where('embedding_model', '==', model), dbSDK.limit(100));
      const docs = await dbSDK.getDocs(source);
      const norm = v => Math.hypot(...v);
      const qLength = norm(vector);
      return docs.docs.map(doc => doc.data()).filter(row => row.embedding?.length === vector.length)
        .map(({ id, title, category, content, embedding }) => ({
          id, title, category, content,
          similarity: embedding.reduce((sum, n, i) => sum + n * vector[i], 0) / (qLength * norm(embedding))
        })).filter(row => row.similarity >= 0.35).sort((a, b) => b.similarity - a.similarity).slice(0, topK);
    },
    saveKnowledge(row) { return dbSDK.setDoc(dbSDK.doc(db, 'knowledge', row.id), row); }
  };
}

export const cloud = {
  name: 'firebase',
  getClient: () => firebaseClient,
  supportsCloudAuth: () => typeof window !== 'undefined' && ['http:', 'https:'].includes(window.location.protocol),
  hasSavedAuthSession() {
    try {
      const key = firebaseSessionKey();
      if (key) return Boolean(localStorage.getItem(key));
      // Before loading the config, use key names only as a hint. Firebase
      // restores and verifies the session for this specific project.
      return Object.keys(localStorage).some(k => /^firebase:authUser:[\w-]+:\[DEFAULT\]$/.test(k));
    } catch { return false; }
  },
  async ensureClient() {
    if (firebaseClient) return firebaseClient;
    if (!this.supportsCloudAuth() || !navigator.onLine) throw new Error('Offline');
    if (!firebaseLoading) {
      firebaseLoading = openFirebase().then(client => (firebaseClient = client))
        .finally(() => { firebaseLoading = null; });
    }
    let timer;
    try {
      return await Promise.race([firebaseLoading, new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Network timeout')), 12000);
      })]);
    } finally { clearTimeout(timer); }
  },
  authErrorMessage: firebaseErrorMessage,
  async signUpWithEmail(email, password) {
    const { auth, authSDK } = await this.ensureClient();
    const session = await authSDK.createUserWithEmailAndPassword(auth, email, password);
    return { session };
  },
  async signInWithEmail(email, password) {
    const { auth, authSDK } = await this.ensureClient();
    const session = await authSDK.signInWithEmailAndPassword(auth, email, password);
    return { session };
  },
  async signInWithGoogle() {
    if (FIREBASE_WEB.projectId !== 'demo-ironlog') return startGoogleRedirect();
    const { auth, authSDK } = await this.ensureClient();
    const provider = new authSDK.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    return authSDK.signInWithPopup(auth, provider);
  },
  async signOutUser() {
    sessionStorage.removeItem(GOOGLE_REQUEST);
    const client = firebaseClient || (firebaseLoading ? await firebaseLoading : null);
    if (client) await client.authSDK.signOut(client.auth);
    else if (firebaseSessionKey()) localStorage.removeItem(firebaseSessionKey());
    firebaseRecovery = null;
  },
  async resetPasswordForEmail(email) {
    const { auth, authSDK } = await this.ensureClient();
    const url = new URL('./', window.location.href).href;
    await authSDK.sendPasswordResetEmail(auth, email, { url });
  },
  async hasPendingRecovery() {
    return Boolean(firebaseRecovery && firebaseRecovery.expires > Date.now());
  },
  async handleRecoveryRedirect() {
    const url = new URL(window.location.href);
    const code = url.searchParams.get('oobCode');
    const mode = url.searchParams.get('mode');
    const hash = new URLSearchParams(url.hash.slice(1));
    const token = hash.get('id_token');
    const state = hash.get('state') || url.searchParams.get('state');
    const cancelled = (hash.get('error') || url.searchParams.get('error')) === 'access_denied';
    const legacy = hash.has('access_token') || hash.has('refresh_token') || hash.has('error') ||
      url.searchParams.has('code') || url.searchParams.has('type') || url.searchParams.has('error');
    if (!mode && !code && !token && !legacy && !url.searchParams.has('id_token')) return { isRecovery: false, error: null };
    for (const key of ['mode','oobCode','apiKey','continueUrl','lang','type','code','error','error_code','error_description','state','id_token']) {
      url.searchParams.delete(key);
    }
    url.hash = '';
    window.history.replaceState(null, '', url);
    firebaseRecovery = null;
    if (cancelled) {
      sessionStorage.removeItem(GOOGLE_REQUEST);
      return { isRecovery: false, error: 'Sign-in was declined. Try Google again or sign in with email.' };
    }
    if (token) return finishGoogleRedirect(token, state, this);
    if (!code || mode !== 'resetPassword') {
      return { isRecovery: false, error: 'This account link is incomplete or expired. Request a new link.' };
    }
    try {
      const { auth, authSDK } = await this.ensureClient();
      const email = await authSDK.verifyPasswordResetCode(auth, code);
      firebaseRecovery = { code, email, expires: Date.now() + 15 * 60 * 1000 };
      return { isRecovery: true, error: null };
    } catch (err) {
      return { isRecovery: false, error: firebaseErrorMessage(err) };
    }
  },
  async updatePassword(password) {
    const { auth, authSDK } = await this.ensureClient();
    if (!await this.hasPendingRecovery()) throw Object.assign(new Error(), { code: 'auth/expired-action-code' });
    const { code } = firebaseRecovery;
    await authSDK.confirmPasswordReset(auth, code, password);
    firebaseRecovery = null;
  }
};
