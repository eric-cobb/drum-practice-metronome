// Removing this browser's copy of the synced data (SPEC §15): offered when you
// sign out and when you delete your account's data. Everything that syncs, and
// what's derived from it, goes; preferences and other device settings stay.

import { db } from '../db/schema';
import { useExerciseStore } from '../state/exercises';
import { useProgressStore } from '../state/progress';
import { useSessionStore } from '../state/sessions';
import { unlinkBrowser } from './engine';

/** Delete sessions, hit logs, progress, progress marks, imported sets, per-set
 *  state and the sync outbox, unlink the browser from its account, and reload
 *  the stores so the app shows an empty history. Call with sync stopped. */
export async function removeLocalData(): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.sessions,
      db.hitLogs,
      db.exerciseProgress,
      db.progressMarks,
      db.userSets,
      db.syncOutbox,
    ],
    async () => {
      await Promise.all([
        db.sessions.clear(),
        db.hitLogs.clear(),
        db.exerciseProgress.clear(),
        db.progressMarks.clear(),
        db.userSets.clear(),
        db.syncOutbox.clear(),
      ]);
    },
  );
  useProgressStore.setState({ bySet: {} });
  await useSessionStore.getState().load();
  // Re-picks the active set (falling back to a bundled one if it was
  // imported) and saves a fresh state for it.
  await useExerciseStore.getState().clearLocalState();
  // Last, so the outbox entry that fresh state queued goes too.
  await unlinkBrowser();
}
