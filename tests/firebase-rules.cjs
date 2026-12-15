// Integration suite. Uses demo-ironlog on loopback only.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const sdk = require('firebase/firestore');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const { firebaseBackupStore } = await import('../js/firebase-backup.js');
  const env = await initializeTestEnvironment({ projectId: 'demo-ironlog',
    firestore: { host: '127.0.0.1', port: 18080, rules: fs.readFileSync(path.resolve(__dirname, '../firestore.rules'), 'utf8') } });
  const uid = randomUUID();
  const primary = env.authenticatedContext(uid).firestore();
  const other = env.authenticatedContext(randomUUID()).firestore();
  const guest = env.unauthenticatedContext().firestore();
  const admin = env.authenticatedContext(randomUUID(), { admin: true }).firestore();
  const ref = db => sdk.doc(db, 'training', uid);
  const part = db => sdk.doc(db, 'training', uid, 'parts', '1');
  const test = async (label, fn) => { await fn(); console.log('PASS', label); };
  const auth = { currentUser: { uid } };
  const store = firebaseBackupStore(primary, sdk, auth);
  const big = { s: [{ notes: '💪🏽'.repeat(100000) }], m: [], w: [] };
  const small = { s: [], m: [], w: [{ w: 54, d: '2026-01-01' }] };
  try {
    await test('Deny signed-out reads', () => assertFails(sdk.getDoc(ref(guest))));
    await test('Deny signed-out writes', () => assertFails(sdk.setDoc(ref(guest), {})));
    await test('Deny malformed owner data', () => assertFails(sdk.setDoc(ref(primary), { revision: 1 })));
    await test('Create an atomic multi-document history', async () => {
      assert.equal(await store.write(uid, big, 0), true);
      assert.deepEqual((await store.read(uid)).state, big);
    });
    await test('Deny reads by other accounts', () => assertFails(sdk.getDoc(ref(other))));
    await test('Deny another account access to overflow data', () => assertFails(sdk.getDoc(part(other))));
    await test('Deny overwrites by other users', () => assertFails(sdk.updateDoc(ref(other), { revision: 2 })));
    await test('Deny listing all accounts', () => assertFails(sdk.getDocs(sdk.collection(primary, 'training'))));
    await test('Deny revision rollback', () => assertFails(sdk.updateDoc(ref(primary), { revision: 1 })));
    await test('Deny deleting a live chunk', () => assertFails(sdk.deleteDoc(part(primary))));
    await test('Stale writers lose, replacing with small snapshot removes overflow', async () => {
      assert.equal(await store.write(uid, small, 1), true);
      assert.equal(await store.write(uid, big, 1), false);
      assert.equal((await sdk.getDoc(part(primary))).exists(), false);
      assert.deepEqual((await store.read(uid)).state, small);
    });
    await test('Only one concurrent transaction can commit the same revision', async () => {
      const res = await Promise.all([store.write(uid, small, 2), store.write(uid, big, 2)]);
      assert.deepEqual([...res].sort(), [false, true]);
      const current = await store.read(uid);
      assert.equal(current.revision, 3);
      assert.deepEqual(current.state, res[0] ? small : big);
    });
    await test('Sign-out prevents cached writer reuse', async () => {
      auth.currentUser = null;
      await assert.rejects(store.write(uid, small, 3), /changed/);
    });
    const id = randomUUID();
    const chunk = db => sdk.doc(db, 'knowledge', id);
    const row = { id, embedding: Array(768).fill(0) };
    await test('Ordinary users cannot publish assistant content', () => assertFails(sdk.setDoc(chunk(primary), row)));
    await test('Admin can publish a shared embedding', () => assertSucceeds(sdk.setDoc(chunk(admin), row)));
    await test('Signed-in users can read shared assistant knowledge', () => assertSucceeds(sdk.getDoc(chunk(primary))));
    await test('Anonymous users cannot read the shared cloud corpus', () => assertFails(sdk.getDoc(chunk(guest))));
  } finally { await env.cleanup(); }
})().catch(err => { console.error(err.message.slice(0, 400)); process.exitCode = 1; });
