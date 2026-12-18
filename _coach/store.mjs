import { cloud } from '../js/firebase.js';
import * as dbs from '../js/vendor/firebase-13.5.1/firebase-firestore-lite.js';
import { loadState, getLocalAccount, getState, saveState, reloadCurrentState, switchLocalAccount } from '../js/state.js';
import { connectSync, getSyncStatus, initSync, pullFromCloud } from '../js/sync.js';
import { applyProgram, cleanProgram, newId, summaryForWeek, validId } from './program.mjs';

export async function session() {
  const { auth, authSDK } = await cloud.ensureClient();
  const uid = auth.currentUser?.uid;
  // Never keep another account's roster in the DOM on a shared device.
  authSDK.onAuthStateChanged(auth, user => {
    if (user?.uid !== uid) {
      document.body.replaceChildren();
      location.reload();
    }
  });
  if (!uid) return null;
  const db = dbs.getFirestore(auth.app);
  const link = id => {
    if (!validId(id)) throw Error('Invalid invitation.');
    return dbs.doc(db, 'coachLinks', id);
  };
  const access = dbs.doc(db, 'coachAccess', uid);
  const clients = dbs.collection(access, 'clients');
  const memberships = field => dbs.getDocs(dbs.query(dbs.collection(db, 'coachLinks'), dbs.where(field, '==', uid)));
  const unpack = doc => ({ ...doc.data(), id:doc.id });
  const identity = (await dbs.getDoc(access)).data();
  const guard = () => {
    if (auth.currentUser?.uid !== uid) throw Error('Your session changed. Sign in again.');
  };
  let started = false;
  async function personal() {
    guard();
    if (!started) {
      const local = loadState();
      if (!getLocalAccount() && !localStorage.getItem('il.guest-claimed') &&
          (local.p || local.a || local.s.length || local.w.length || local.m.length || Object.keys(local.routines).length) &&
          !confirm('This browser has a guest log. Continue only if it is yours. IronLog can add it to your signed-in account and back it up privately.')) {
        throw Error('No changes made. Open your own workout log before continuing.');
      }
      initSync(() => {});
      await connectSync({ required:true });
      started = true;
    }
    for (let i = 0; i < 100 && getSyncStatus().user?.id !== uid; i++)
      await new Promise(resolve => setTimeout(resolve, 50));
    if (getSyncStatus().user?.id !== uid || !await pullFromCloud() || getLocalAccount() !== 'firebase:' + uid)
      throw Error('Could not load your private log. Please reconnect and try again.');
    guard();
    return reloadCurrentState();
  }
  return {
    uid, email:auth.currentUser.email, identity:identity?.enabled ? identity : null,
    async roster() {
      const [privateRows, shared] = await Promise.all([dbs.getDocs(clients), memberships('coachId')]);
      const byId = new Map(shared.docs.map(d => [d.id,d.data()]));
      return privateRows.docs.map(d => ({ ...unpack(d), ...byId.get(d.id) }));
    },
    async save(row, details, plan) {
      const replace = row && plan && (!row.coachId || (!row.memberId && row.expires <= Date.now()));
      const id = replace ? newId() : row?.id || newId();
      const ref = dbs.doc(clients, id);
      const program = plan ? JSON.stringify(cleanProgram(plan)) : null;
      const batch = dbs.writeBatch(db);
      // Versions are enforced by rules. A stale editor cannot overwrite a
      // colleague's revision, re-create a revoked link or erase a check-in.
      if (replace) {
        batch.delete(dbs.doc(clients, row.id));
        if (row.coachId) batch.delete(link(row.id));
      }
      batch.set(ref, { ...details, version:replace ? 1 : (row?.version || 0) + 1 });
      if (!row || replace) {
        batch.set(link(id), { coachId:uid, memberId:null, studio:identity.studio, trainer:identity.trainer,
          program, revision:1, accepted:0, report:null, expires:Date.now() + 7*86400000 - 60000 });
      } else if (program && program !== row.program) {
        batch.update(link(id), { program, revision:row.revision + 1 });
      }
      await batch.commit();
      return id;
    },
    async remove(row) {
      const batch = dbs.writeBatch(db);
      batch.delete(dbs.doc(clients, row.id));
      if (row.coachId) batch.delete(link(row.id));
      await batch.commit();
    },
    async links() { return (await memberships('memberId')).docs.map(unpack); },
    async invitation(id) { return unpack(await dbs.getDoc(link(id))); },
    async claim(row) {
      await dbs.runTransaction(db, async tx => {
        const current = (await tx.get(link(row.id))).data();
        if (current.memberId || current.revision !== row.revision || current.coachId !== row.coachId ||
            current.program !== row.program) throw Error('This invitation changed. Reload to see the latest version.');
        tx.update(link(row.id), { memberId:uid });
      });
    },
    async adopt(row) {
      const latest = (await dbs.getDoc(link(row.id))).data();
      if (latest.memberId !== uid || latest.revision !== row.revision || latest.program !== row.program)
        throw Error('The plan changed. Reload to review the new version.');
      const state = await personal();
      guard();
      Object.assign(state, applyProgram(state, row.id, JSON.parse(row.program)));
      if (!saveState()) {
        reloadCurrentState();
        throw Error('Your log could not be saved. Please check device storage and try again.');
      }
      if (!await pullFromCloud()) throw Error('Schedule saved on this device. Reconnect and apply it again to finish backup.');
      try { await dbs.updateDoc(link(row.id), { accepted:row.revision }); }
      catch { throw Error('Schedule saved. Refresh to check for a newer plan or a disconnected coach.'); }
    },
    async preview() { await personal(); return summaryForWeek(getState().s); },
    async report(row, report) { await dbs.updateDoc(link(row.id), { report }); },
    async disconnect(row) { await dbs.deleteDoc(link(row.id)); }
  };
}

export async function authenticate(action, email, password) {
  try {
    if (action === 'google') return await cloud.signInWithGoogle();
    if (action === 'reset') return await cloud.resetPasswordForEmail(email);
    if (action === 'register') await cloud.signUpWithEmail(email,password);
    else await cloud.signInWithEmail(email,password);
  } catch (error) { throw Error(cloud.authErrorMessage(error)); }
}

export async function logout() {
  loadState();
  if (getLocalAccount()) switchLocalAccount(null);
  await cloud.signOutUser();
  location.replace('./coach.html');
}
