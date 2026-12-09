// Per-exercise progress (SPEC §7, ARCHITECTURE §progress.ts). Backed by the
// `exerciseProgress` Dexie table; updated incrementally as sessions finalize.
// The session log remains the source of truth; this is a derived, fast-lookup
// index that powers the selector's completion tiles.
//
// The merge logic is split out as pure helpers so it can be unit-tested without
// touching IndexedDB. The Zustand store caches the active set's progress as a
// Map<exerciseId, ExerciseProgress> for reactive UI lookups.

import { create } from 'zustand';
import { db } from '../db/schema';
import { readLocal, writeLocal } from '../storage';
import { enqueue, outboxEntry } from '../sync/outbox';
import type { ExerciseProgress, ProgressMark, Session } from '../types';

// --- Pure helpers (testable) -------------------------------------------------

/** Composite primary key for the exerciseProgress table. */
export const progressKey = (setId: string, exerciseId: string): string =>
  `${setId}:${exerciseId}`;

/** A session counts as "completing" the exercise iff it hit target reps at or
 *  above the set's default tempo (SPEC §7 completion definition). */
export function meetsCompletion(
  session: Pick<Session, 'repsCompleted' | 'targetReps' | 'endBpm'>,
  setDefaultBpm: number,
): boolean {
  return (
    session.repsCompleted >= session.targetReps &&
    session.endBpm >= setDefaultBpm
  );
}

/** Fold one session into an existing progress row (or build a fresh one when
 *  `existing` is null). Completion is monotonic — once true, stays true even if
 *  the new session is below threshold. */
export function applySession(
  existing: ExerciseProgress | null,
  session: Session,
  setDefaultBpm: number,
  now: number,
): ExerciseProgress | null {
  if (
    session.mode !== 'exercise' ||
    !session.exerciseSetId ||
    !session.exerciseId
  ) {
    return null;
  }
  const sessionMeets = meetsCompletion(session, setDefaultBpm);
  const wasCompleted = existing?.completed ?? false;

  return {
    id: progressKey(session.exerciseSetId, session.exerciseId),
    setId: session.exerciseSetId,
    exerciseId: session.exerciseId,
    completed: wasCompleted || sessionMeets,
    bestBpm: sessionMeets
      ? Math.max(existing?.bestBpm ?? 0, session.endBpm)
      : (existing?.bestBpm ?? null),
    totalReps: (existing?.totalReps ?? 0) + session.repsCompleted,
    totalSessions: (existing?.totalSessions ?? 0) + 1,
    firstCompletedAt: existing?.firstCompletedAt ?? (sessionMeets ? now : null),
    lastPracticedAt: now,
  };
}

// --- Rebuilding from the session log (account sync) ------------------------
//
// With account sync, progress is rebuilt from the merged session log plus the
// progress marks (manual completions and resets) instead of syncing these
// rows, which would double-count totals when two devices merge.

export const completeMarkKey = (setId: string, exerciseId: string): string =>
  `complete:${setId}:${exerciseId}`;
export const resetMarkKey = (setId: string): string => `reset:${setId}`;

/** Merge two marks with the same key: the newer one wins. Marking an exercise
 *  complete folds in the earlier mark's tempo locally (markCompleted), so the
 *  newest mark already carries the highest tempo since the last reset. */
export function mergeMark(a: ProgressMark, b: ProgressMark): ProgressMark {
  return a.at >= b.at ? a : b;
}

/** Progress rows for one set, folded from its sessions and marks. Sessions
 *  that started at or before the set's latest reset don't count, nor do
 *  completion marks made before it. */
export function rebuildProgress(
  setId: string,
  setDefaultBpm: number,
  sessions: Session[],
  marks: ProgressMark[],
): Record<string, ExerciseProgress> {
  const resetAt = Math.max(
    -Infinity,
    ...marks
      .filter((m) => m.type === 'reset' && m.setId === setId)
      .map((m) => m.at),
  );
  const rows: Record<string, ExerciseProgress> = {};
  const ordered = sessions
    .filter(
      (s) =>
        s.mode === 'exercise' &&
        s.exerciseSetId === setId &&
        s.exerciseId &&
        s.startTime > resetAt,
    )
    .sort((a, b) => a.startTime - b.startTime);
  for (const s of ordered) {
    const next = applySession(
      rows[s.exerciseId!] ?? null,
      s,
      setDefaultBpm,
      s.endTime,
    );
    if (next) rows[s.exerciseId!] = next;
  }
  for (const m of marks) {
    if (m.type !== 'complete' || m.setId !== setId || m.at <= resetAt) continue;
    const row = rows[m.exerciseId];
    rows[m.exerciseId] = {
      id: progressKey(setId, m.exerciseId),
      setId,
      exerciseId: m.exerciseId,
      completed: true,
      bestBpm: Math.max(row?.bestBpm ?? 0, m.bpm),
      totalReps: row?.totalReps ?? 0,
      totalSessions: row?.totalSessions ?? 0,
      firstCompletedAt: Math.min(row?.firstCompletedAt ?? m.at, m.at),
      lastPracticedAt: Math.max(row?.lastPracticedAt ?? m.at, m.at),
    };
  }
  return rows;
}

/** Infer when a set's progress was last reset, for data from before resets
 *  were recorded: the latest cut-off such that the sessions after it account
 *  for exactly the session counts in the existing rows. Null when all sessions
 *  are counted, or when no cut-off fits (for example, deleted or imported
 *  sessions, which never updated the rows). */
export function inferResetAt(
  setId: string,
  sessions: Session[],
  rows: ExerciseProgress[],
): number | null {
  const ordered = sessions
    .filter(
      (s) => s.mode === 'exercise' && s.exerciseSetId === setId && s.exerciseId,
    )
    .sort((a, b) => a.startTime - b.startTime);
  const target = new Map(rows.map((r) => [r.exerciseId, r.totalSessions]));
  const matches = (from: number): boolean => {
    const counts = new Map<string, number>();
    for (let i = from; i < ordered.length; i++) {
      const id = ordered[i].exerciseId!;
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    for (const id of new Set([...counts.keys(), ...target.keys()])) {
      if ((counts.get(id) ?? 0) !== (target.get(id) ?? 0)) return false;
    }
    return true;
  };
  if (matches(0)) return null;
  for (let i = 1; i <= ordered.length; i++) {
    if (matches(i)) return ordered[i - 1].startTime;
  }
  return null;
}

/** Marks that reproduce the existing rows on top of the session log: a reset
 *  where one evidently happened, and a completion for each row whose
 *  completion or best tempo the sessions alone don't explain (from "Mark as
 *  completed"). */
export function marksForExistingProgress(
  setId: string,
  setDefaultBpm: number,
  sessions: Session[],
  rows: ExerciseProgress[],
): ProgressMark[] {
  const marks: ProgressMark[] = [];
  const resetAt = inferResetAt(setId, sessions, rows);
  if (resetAt !== null) {
    marks.push({ key: resetMarkKey(setId), type: 'reset', setId, at: resetAt });
  }
  const rebuilt = rebuildProgress(setId, setDefaultBpm, sessions, marks);
  for (const row of rows) {
    if (!row.completed) continue;
    const r = rebuilt[row.exerciseId];
    const bpm = row.bestBpm ?? setDefaultBpm;
    if (r?.completed && (r.bestBpm ?? 0) >= bpm) continue;
    const at = row.firstCompletedAt ?? row.lastPracticedAt ?? Date.now();
    marks.push({
      key: completeMarkKey(setId, row.exerciseId),
      type: 'complete',
      setId,
      exerciseId: row.exerciseId,
      bpm,
      // After any inferred reset, so the mark survives it.
      at: resetAt !== null ? Math.max(at, resetAt + 1) : at,
    });
  }
  return marks;
}

// --- Dexie wrappers ----------------------------------------------------------

/** Fold one finalized session into the progress table (no-op for Free sessions
 *  and for exercise sessions missing setId/exerciseId). */
export async function recordSession(
  session: Session,
  setDefaultBpm: number,
): Promise<void> {
  if (
    session.mode !== 'exercise' ||
    !session.exerciseSetId ||
    !session.exerciseId
  ) {
    return;
  }
  const id = progressKey(session.exerciseSetId, session.exerciseId);
  const existing = (await db.exerciseProgress.get(id)) ?? null;
  const updated = applySession(existing, session, setDefaultBpm, Date.now());
  if (updated) await db.exerciseProgress.put(updated);
}

export async function getProgress(
  setId: string,
  exerciseId: string,
): Promise<ExerciseProgress | null> {
  return (
    (await db.exerciseProgress.get(progressKey(setId, exerciseId))) ?? null
  );
}

export async function getProgressForSet(
  setId: string,
): Promise<ExerciseProgress[]> {
  return db.exerciseProgress.where('setId').equals(setId).toArray();
}

/** Count of completed exercises in a set — used in the set-picker summary. */
export async function getCompletedCount(setId: string): Promise<number> {
  return db.exerciseProgress
    .where('setId')
    .equals(setId)
    .filter((p) => p.completed)
    .count();
}

/** Wipe all progress rows for one set; other sets are untouched (SPEC §7). */
export async function resetSetProgress(setId: string): Promise<void> {
  const mark: ProgressMark = {
    key: resetMarkKey(setId),
    type: 'reset',
    setId,
    at: Date.now(),
  };
  await db.transaction(
    'rw',
    [db.exerciseProgress, db.progressMarks, db.syncOutbox],
    async () => {
      await db.exerciseProgress.where('setId').equals(setId).delete();
      await db.progressMarks.put(mark);
      await enqueue([outboxEntry('progressMark', mark.key, 'put')]);
    },
  );
}

/** Replace a set's progress rows with ones rebuilt from the session log and
 *  marks (after sync brought in changes), and refresh the cache if loaded. */
export async function rebuildSetProgress(
  setId: string,
  setDefaultBpm: number,
): Promise<void> {
  await db.transaction(
    'rw',
    [db.sessions, db.exerciseProgress, db.progressMarks],
    async () => {
      const [sessions, marks] = await Promise.all([
        db.sessions.where('exerciseSetId').equals(setId).toArray(),
        db.progressMarks.where('setId').equals(setId).toArray(),
      ]);
      const rows = rebuildProgress(setId, setDefaultBpm, sessions, marks);
      await db.exerciseProgress.where('setId').equals(setId).delete();
      await db.exerciseProgress.bulkPut(Object.values(rows));
    },
  );
  if (useProgressStore.getState().bySet[setId]) {
    await useProgressStore.getState().loadSet(setId);
  }
}

// --- One-time migration to progress marks ------------------------------------

const MARKS_MIGRATED_KEY = 'metronome-progress-marks-migrated';

function readMigratedSets(): Set<string> {
  try {
    const parsed = JSON.parse(readLocal(MARKS_MIGRATED_KEY) ?? '[]') as unknown;
    return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
  } catch {
    return new Set();
  }
}

/** For progress recorded before marks existed, write the marks that let it be
 *  rebuilt from the session log (marksForExistingProgress). Runs once per set,
 *  for the sets passed in (the loaded registry); a user set deleted now and
 *  re-imported later is migrated then. Leaves the existing rows untouched. */
export async function migrateProgressMarks(
  sets: { id: string; defaultBpm: number }[],
): Promise<void> {
  const done = readMigratedSets();
  const pending = sets.filter((x) => !done.has(x.id));
  if (pending.length === 0) return;
  await db.transaction(
    'rw',
    [db.sessions, db.exerciseProgress, db.progressMarks, db.syncOutbox],
    async () => {
      for (const { id, defaultBpm } of pending) {
        const [rows, sessions, existing] = await Promise.all([
          db.exerciseProgress.where('setId').equals(id).toArray(),
          db.sessions.where('exerciseSetId').equals(id).toArray(),
          db.progressMarks.where('setId').equals(id).count(),
        ]);
        if (existing > 0) continue; // marks already recorded since
        const marks = marksForExistingProgress(id, defaultBpm, sessions, rows);
        if (marks.length === 0) continue;
        await db.progressMarks.bulkPut(marks);
        await enqueue(
          marks.map((m) => outboxEntry('progressMark', m.key, 'put')),
        );
      }
    },
  );
  for (const x of pending) done.add(x.id);
  writeLocal(MARKS_MIGRATED_KEY, JSON.stringify([...done]));
}

// --- Reactive cache ----------------------------------------------------------

interface ProgressState {
  /** Active set's progress keyed by exerciseId for O(1) selector lookups.
   *  Empty when no set is loaded yet. */
  bySet: Record<string, Record<string, ExerciseProgress>>;
  /** Load (or refresh) the cache for one set from Dexie. */
  loadSet: (setId: string) => Promise<void>;
  /** Persist a session and update the in-memory cache for live tile updates. */
  record: (session: Session, setDefaultBpm: number) => Promise<void>;
  /** Reset progress for a set (DB + cache). */
  reset: (setId: string) => Promise<void>;
  /** Manually mark one exercise as complete (SPEC §7 "Mark as completed").
   *  Sets `completed: true` and lifts `bestBpm` if the supplied bpm is higher.
   *  Does NOT increment totalReps / totalSessions — this isn't a real session. */
  markCompleted: (
    setId: string,
    exerciseId: string,
    bpm: number,
  ) => Promise<void>;
}

export const useProgressStore = create<ProgressState>((set, get) => ({
  bySet: {},

  loadSet: async (setId) => {
    const rows = await getProgressForSet(setId);
    const byId: Record<string, ExerciseProgress> = {};
    for (const row of rows) byId[row.exerciseId] = row;
    set((state) => ({ bySet: { ...state.bySet, [setId]: byId } }));
  },

  record: async (session, setDefaultBpm) => {
    await recordSession(session, setDefaultBpm);
    if (
      session.mode !== 'exercise' ||
      !session.exerciseSetId ||
      !session.exerciseId
    ) {
      return;
    }
    const setId = session.exerciseSetId;
    const exerciseId = session.exerciseId;
    const existing = get().bySet[setId]?.[exerciseId] ?? null;
    const updated = applySession(existing, session, setDefaultBpm, Date.now());
    if (!updated) return;
    set((state) => ({
      bySet: {
        ...state.bySet,
        [setId]: { ...(state.bySet[setId] ?? {}), [exerciseId]: updated },
      },
    }));
  },

  reset: async (setId) => {
    await resetSetProgress(setId);
    set((state) => ({ bySet: { ...state.bySet, [setId]: {} } }));
  },

  markCompleted: async (setId, exerciseId, bpm) => {
    const id = progressKey(setId, exerciseId);
    const existing = (await db.exerciseProgress.get(id)) ?? null;
    const now = Date.now();
    const updated: ExerciseProgress = {
      id,
      setId,
      exerciseId,
      completed: true,
      bestBpm: Math.max(existing?.bestBpm ?? 0, bpm),
      totalReps: existing?.totalReps ?? 0,
      totalSessions: existing?.totalSessions ?? 0,
      firstCompletedAt: existing?.firstCompletedAt ?? now,
      lastPracticedAt: now,
    };
    await db.transaction(
      'rw',
      [db.exerciseProgress, db.progressMarks, db.syncOutbox],
      async () => {
        await db.exerciseProgress.put(updated);
        const key = completeMarkKey(setId, exerciseId);
        const [prior, reset] = await Promise.all([
          db.progressMarks.get(key),
          db.progressMarks.get(resetMarkKey(setId)),
        ]);
        const priorBpm =
          prior?.type === 'complete' && prior.at > (reset?.at ?? -Infinity)
            ? prior.bpm
            : 0;
        await db.progressMarks.put({
          key,
          type: 'complete',
          setId,
          exerciseId,
          bpm: Math.max(priorBpm, bpm),
          at: now,
        });
        await enqueue([outboxEntry('progressMark', key, 'put')]);
      },
    );
    set((state) => ({
      bySet: {
        ...state.bySet,
        [setId]: { ...(state.bySet[setId] ?? {}), [exerciseId]: updated },
      },
    }));
  },
}));
