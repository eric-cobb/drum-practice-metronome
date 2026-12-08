// IndexedDB schema for the session log + per-exercise progress (ARCHITECTURE
// §Persistence). Dexie wraps IndexedDB; session-domain logic lives in
// state/sessions.ts and progress logic in state/progress.ts. Those are the only
// modules that should touch `db` directly.
//
// v1: sessions only.
// v4: added `hitLogs` (per-hit MIDI log, keyed by session id — SPEC §14).
// v2: added `exerciseProgress` table (selector-fast progress lookup, SPEC §7)
//     and an `exerciseSetId` index on sessions so per-set queries can use it.
// v5: account-sync groundwork (PLAN-account-sync.md): a `syncId` index on
//     sessions (backfilled), `progressMarks` (manual completions and resets),
//     and `syncOutbox` (changes waiting to upload). The sync layer in src/sync/
//     also touches `db`.

import Dexie, { type Table } from 'dexie';
import type {
  ExerciseProgress,
  OutboxEntry,
  ProgressMark,
  Session,
  UserSet,
} from '../types';
import { sessionSyncId } from '../sync/ids';
import type { HitLog } from '../tracking/hitLog';

export class MetronomeDB extends Dexie {
  sessions!: Table<Session, number>;
  /** One row per (setId, exerciseId) tuple; key is `${setId}:${exerciseId}`. */
  exerciseProgress!: Table<ExerciseProgress, string>;
  /** User-imported exercise sets (ARCHITECTURE §Exercise Data Loading). The
   *  bundled sets live in `src/data/exercises/` and are loaded via Vite's glob
   *  import; this table is the runtime-imported half. */
  userSets!: Table<UserSet, string>;
  /** Per-hit MIDI logs, one row per tracked session (SPEC §14). */
  hitLogs!: Table<HitLog, number>;
  /** Progress events that aren't sessions (types.ts ProgressMark). */
  progressMarks!: Table<ProgressMark, string>;
  /** Changes waiting to upload, one per record (types.ts OutboxEntry). */
  syncOutbox!: Table<OutboxEntry, string>;

  constructor(name = 'MetronomeDB') {
    super(name);
    this.version(1).stores({
      sessions: '++id, startTime, mode, exerciseId',
    });
    this.version(2).stores({
      sessions: '++id, startTime, mode, exerciseSetId, exerciseId',
      exerciseProgress: 'id, setId, completed, lastPracticedAt',
    });
    this.version(3).stores({
      sessions: '++id, startTime, mode, exerciseSetId, exerciseId',
      exerciseProgress: 'id, setId, completed, lastPracticedAt',
      userSets: 'id, importedAt',
    });
    this.version(4).stores({
      sessions: '++id, startTime, mode, exerciseSetId, exerciseId',
      exerciseProgress: 'id, setId, completed, lastPracticedAt',
      userSets: 'id, importedAt',
      hitLogs: 'sessionId',
    });
    this.version(5)
      .stores({
        sessions: '++id, startTime, mode, exerciseSetId, exerciseId, syncId',
        exerciseProgress: 'id, setId, completed, lastPracticedAt',
        userSets: 'id, importedAt',
        hitLogs: 'sessionId',
        progressMarks: 'key, setId',
        syncOutbox: 'ref',
      })
      .upgrade(async (tx) => {
        await tx
          .table<Session, number>('sessions')
          .toCollection()
          .modify((s) => {
            s.syncId ??= sessionSyncId(s);
            s.updatedAt ??= s.endTime;
          });
      });
  }
}

export const db = new MetronomeDB();
