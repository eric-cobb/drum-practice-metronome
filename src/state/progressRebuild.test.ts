import { describe, expect, it } from 'vitest';
import {
  applySession,
  completeMarkKey,
  inferResetAt,
  marksForExistingProgress,
  mergeMark,
  rebuildProgress,
  resetMarkKey,
} from './progress';
import type { ExerciseProgress, ProgressMark, Session } from '../types';

const SET = 'set';
const DEFAULT_BPM = 60;

let t = 0;
function session(exerciseId: string, over: Partial<Session> = {}): Session {
  t += 100_000;
  return {
    startTime: t,
    endTime: t + 60_000,
    durationSeconds: 60,
    mode: 'exercise',
    exerciseName: '',
    exerciseSetId: SET,
    exerciseId,
    startBpm: 80,
    endBpm: 80,
    timeSignature: { numerator: 4, denominator: 4 },
    subdivision: 'eighth',
    barsPerRep: 2,
    targetReps: 20,
    repsCompleted: 20,
    dropoutConfig: null,
    rampConfig: null,
    completed: true,
    notes: '',
    ...over,
  };
}

/** What the app's incremental `record` would have produced. */
function incremental(sessions: Session[]): ExerciseProgress[] {
  const rows: Record<string, ExerciseProgress> = {};
  for (const s of sessions) {
    const next = applySession(
      rows[s.exerciseId!] ?? null,
      s,
      DEFAULT_BPM,
      s.endTime,
    );
    if (next) rows[s.exerciseId!] = next;
  }
  return Object.values(rows);
}

const reset = (at: number): ProgressMark => ({
  key: resetMarkKey(SET),
  type: 'reset',
  setId: SET,
  at,
});
const complete = (exerciseId: string, bpm: number, at: number) =>
  ({
    key: completeMarkKey(SET, exerciseId),
    type: 'complete',
    setId: SET,
    exerciseId,
    bpm,
    at,
  }) as ProgressMark;

describe('rebuildProgress', () => {
  it('matches the incremental fold for plain sessions', () => {
    const sessions = [
      session('a', { endBpm: 70 }),
      session('b', { repsCompleted: 5 }),
      session('a', { endBpm: 90 }),
    ];
    const rebuilt = rebuildProgress(SET, DEFAULT_BPM, sessions, []);
    expect(Object.values(rebuilt)).toEqual(incremental(sessions));
    expect(rebuilt.a.bestBpm).toBe(90);
    expect(rebuilt.a.totalSessions).toBe(2);
  });

  it('is independent of session order', () => {
    const sessions = [session('a'), session('a', { endBpm: 100 })];
    expect(
      rebuildProgress(SET, DEFAULT_BPM, [...sessions].reverse(), []),
    ).toEqual(rebuildProgress(SET, DEFAULT_BPM, sessions, []));
  });

  it('ignores other sets, Free sessions, and sessions before a reset', () => {
    const before = session('a');
    const after = session('a', { endBpm: 70 });
    const rebuilt = rebuildProgress(
      SET,
      DEFAULT_BPM,
      [
        before,
        after,
        session('a', { exerciseSetId: 'other' }),
        session('a', { mode: 'free' }),
      ],
      [reset(before.endTime)],
    );
    expect(rebuilt.a.totalSessions).toBe(1);
    expect(rebuilt.a.bestBpm).toBe(70);
  });

  it('applies completion marks made after the last reset', () => {
    const s = session('a', { endBpm: 40 }); // below the set default: not complete
    const rebuilt = rebuildProgress(
      SET,
      DEFAULT_BPM,
      [s],
      [complete('a', 75, s.endTime + 1), complete('b', 65, 10), reset(5)],
    );
    expect(rebuilt.a).toMatchObject({
      completed: true,
      bestBpm: 75,
      totalSessions: 1,
    });
    expect(rebuilt.b).toMatchObject({
      completed: true,
      bestBpm: 65,
      totalSessions: 0,
    });
    const afterLateReset = rebuildProgress(
      SET,
      DEFAULT_BPM,
      [s],
      [complete('b', 65, 10), reset(20)],
    );
    expect(afterLateReset.b).toBeUndefined();
  });
});

describe('mergeMark', () => {
  it('keeps the newer mark', () => {
    expect(mergeMark(complete('a', 90, 1), complete('a', 70, 2))).toEqual(
      complete('a', 70, 2),
    );
    expect(mergeMark(reset(5), reset(3))).toEqual(reset(5));
  });
});

describe('inferResetAt', () => {
  it('is null when the rows count every session', () => {
    const sessions = [session('a'), session('b')];
    expect(inferResetAt(SET, sessions, incremental(sessions))).toBeNull();
  });

  it('finds the cut-off after which sessions match the rows', () => {
    const old = [session('a'), session('b'), session('a')];
    const recent = [session('b'), session('c')];
    const at = inferResetAt(SET, [...old, ...recent], incremental(recent));
    expect(at).toBe(old[2].startTime);
  });

  it('finds a reset with no sessions since', () => {
    const old = [session('a'), session('b')];
    expect(inferResetAt(SET, old, [])).toBe(old[1].startTime);
  });

  it('is null when no cut-off fits', () => {
    const sessions = [session('a'), session('b')];
    const rows = incremental(sessions).map((r) => ({
      ...r,
      totalSessions: r.totalSessions + 1, // a deleted session was counted
    }));
    expect(inferResetAt(SET, sessions, rows)).toBeNull();
  });
});

describe('marksForExistingProgress', () => {
  it('needs no marks when the sessions explain the rows', () => {
    const sessions = [session('a'), session('b', { endBpm: 40 })];
    expect(
      marksForExistingProgress(
        SET,
        DEFAULT_BPM,
        sessions,
        incremental(sessions),
      ),
    ).toEqual([]);
  });

  it('reproduces a reset and a manual completion', () => {
    const old = [session('a'), session('b')];
    const recent = [session('a', { endBpm: 70 }), session('c', { endBpm: 40 })];
    const rows = incremental(recent);
    // "Mark as completed" on c at 64 bpm after the reset.
    const c = rows.find((r) => r.exerciseId === 'c')!;
    Object.assign(c, { completed: true, bestBpm: 64, firstCompletedAt: 999 });

    const sessions = [...old, ...recent];
    const marks = marksForExistingProgress(SET, DEFAULT_BPM, sessions, rows);
    expect(marks.map((m) => m.key).sort()).toEqual(
      [completeMarkKey(SET, 'c'), resetMarkKey(SET)].sort(),
    );

    const rebuilt = rebuildProgress(SET, DEFAULT_BPM, sessions, marks);
    for (const row of rows) {
      expect(rebuilt[row.exerciseId]).toMatchObject({
        completed: row.completed,
        bestBpm: row.bestBpm,
        totalSessions: row.totalSessions,
        totalReps: row.totalReps,
      });
    }
    expect(rebuilt.b).toBeUndefined();
  });
});
