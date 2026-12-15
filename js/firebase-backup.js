// Firestore limits each document to 1 MiB. Keep the common case to one
// document, and commit larger histories as one transaction with their header.
const BACKUP_PART_BYTES = 680000;
const MAX_BACKUP_PARTS = 14;

export function encodeFirebaseBackup(snapshot) {
  const text = JSON.stringify(snapshot);
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > BACKUP_PART_BYTES * MAX_BACKUP_PARTS) {
    throw new Error('This backup is too large to sync. Export a local backup.');
  }
  const parts = [];
  for (let start = 0; start < bytes.length;) {
    let end = Math.min(start + BACKUP_PART_BYTES, bytes.length);
    while (end < bytes.length && (bytes[end] & 192) === 128) end--;
    parts.push(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(start, end)));
    start = end;
  }
  if (parts.length > MAX_BACKUP_PARTS) throw new Error('Backup exceeds the per-transaction limit.');
  return parts;
}

function validateFirebaseHeader(header) {
  if (header.version !== 1 || !Number.isSafeInteger(header.revision) || header.revision < 1 ||
      !Number.isInteger(header.count) || header.count < 1 || header.count > MAX_BACKUP_PARTS ||
      typeof header.payload !== 'string') throw new Error('Unsupported cloud backup. Your local log is unchanged.');
}

export function decodeFirebaseBackup(header, extra) {
  validateFirebaseHeader(header);
  if (header.count !== extra.length + 1 || extra.some((p, i) => !p || p.revision !== header.revision ||
    p.index !== i + 1 || typeof p.payload !== 'string')) throw new Error('Incomplete cloud backup.');
  const result = JSON.parse(header.payload + extra.map(p => p.payload).join(''));
  if (!result || typeof result !== 'object' || Array.isArray(result) ||
      !['w', 'm', 's'].every(k => Array.isArray(result[k]))) throw new Error('Invalid cloud backup.');
  return result;
}

export function firebaseBackupStore(db, sdk, auth) {
  const assertOwner = uid => {
    if (!uid || auth.currentUser?.uid !== uid) throw new Error('The signed-in account changed.');
  };
  const headerRef = uid => sdk.doc(db, 'training', uid);
  const partRef = (uid, i) => sdk.doc(db, 'training', uid, 'parts', String(i));

  return {
    async read(uid) {
      assertOwner(uid);
      const snapshot = await sdk.getDoc(headerRef(uid));
      assertOwner(uid);
      if (!snapshot.exists()) return null;
      const header = snapshot.data();
      validateFirebaseHeader(header);
      const extra = await Promise.all(Array.from({ length: header.count - 1 },
        (_, i) => sdk.getDoc(partRef(uid, i + 1)).then(doc => doc.data())));
      assertOwner(uid);
      // A concurrent write may have replaced all parts since the first read.
      if (extra.some(p => p?.revision !== header.revision)) return { conflict: true };
      return { state: decodeFirebaseBackup(header, extra), revision: header.revision };
    },
    async write(uid, snapshot, expected) {
      assertOwner(uid);
      const parts = encodeFirebaseBackup(snapshot);
      return sdk.runTransaction(db, async tx => {
        const ref = headerRef(uid);
        const previous = (await tx.get(ref)).data();
        assertOwner(uid);
        if (previous) validateFirebaseHeader(previous);
        if ((previous?.revision || 0) !== expected) return false;
        const revision = expected + 1;
        tx.set(ref, { version: 1, revision, count: parts.length, payload: parts[0] });
        for (let i = 1; i < parts.length; i++) {
          tx.set(partRef(uid, i), { index: i, revision, payload: parts[i] });
        }
        for (let i = parts.length; i < (previous?.count || 0); i++) tx.delete(partRef(uid, i));
        return true;
      }).catch(async err => {
        // Rules can reject a stale revision before the SDK reports a conflict.
        // Retry a merge only if a fresh, authorized read proves the race.
        if (!['permission-denied', 'aborted', 'failed-precondition'].includes(err.code)) throw err;
        assertOwner(uid);
        const latest = (await sdk.getDoc(headerRef(uid))).data();
        if (latest && latest.revision > expected) return false;
        throw err;
      });
    }
  };
}
