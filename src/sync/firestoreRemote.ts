// Firestore implementation of the sync Remote (remote.ts). Loaded lazily with
// the rest of Firebase. Layout: users/{uid}/{collection}/{key}, protected by
// firestore.rules (each user reads, writes and deletes only their own tree).

import type { SyncKind } from '../types';
import { loadFirebase, useEmulators } from './firebase';
import { COLLECTIONS, SYNC_KINDS, type Remote, type RemoteDoc } from './remote';

/** Firestore allows up to 500 writes per batch. */
const BATCH_SIZE = 400;

let firestore: Promise<{
  db: import('firebase/firestore/lite').Firestore;
  fs: typeof import('firebase/firestore/lite');
}> | null = null;

function loadFirestore() {
  firestore ??= (async () => {
    const [{ app }, fs] = await Promise.all([
      loadFirebase(),
      import('firebase/firestore/lite'),
    ]);
    const db = fs.getFirestore(app);
    if (useEmulators) fs.connectFirestoreEmulator(db, '127.0.0.1', 8080);
    return { db, fs };
  })();
  firestore.catch(() => {
    firestore = null;
  });
  return firestore;
}

export function createFirestoreRemote(uid: string): Remote {
  const col = (
    fs: typeof import('firebase/firestore/lite'),
    db: import('firebase/firestore/lite').Firestore,
    kind: SyncKind,
  ) => fs.collection(db, 'users', uid, COLLECTIONS[kind]);

  return {
    async write(writes) {
      const { db, fs } = await loadFirestore();
      for (let i = 0; i < writes.length; i += BATCH_SIZE) {
        const batch = fs.writeBatch(db);
        for (const w of writes.slice(i, i + BATCH_SIZE)) {
          batch.set(fs.doc(col(fs, db, w.kind), w.key), {
            payload: w.payload,
            deleted: w.deleted,
            updatedAt: w.updatedAt,
            serverUpdatedAt: fs.serverTimestamp(),
          });
        }
        await batch.commit();
      }
    },

    async readSince(kind, since) {
      const { db, fs } = await loadFirestore();
      const snap = await fs.getDocs(
        fs.query(
          col(fs, db, kind),
          fs.where('serverUpdatedAt', '>=', fs.Timestamp.fromMillis(since)),
        ),
      );
      return snap.docs.map((d): RemoteDoc => {
        const data = d.data();
        return {
          kind,
          key: d.id,
          payload: typeof data.payload === 'string' ? data.payload : null,
          deleted: data.deleted === true,
          updatedAt: Number(data.updatedAt) || 0,
          serverUpdatedAt:
            (
              data.serverUpdatedAt as import('firebase/firestore/lite').Timestamp
            )?.toMillis?.() ?? 0,
        };
      });
    },

    async deleteAll() {
      const { db, fs } = await loadFirestore();
      let deleted = 0;
      for (const kind of SYNC_KINDS) {
        // A page at a time until the collection is empty, which also catches
        // anything another device wrote meanwhile.
        for (;;) {
          const snap = await fs.getDocs(
            fs.query(col(fs, db, kind), fs.limit(BATCH_SIZE)),
          );
          if (snap.empty) break;
          const batch = fs.writeBatch(db);
          for (const d of snap.docs) batch.delete(d.ref);
          await batch.commit();
          deleted += snap.size;
        }
      }
      return deleted;
    },
  };
}
