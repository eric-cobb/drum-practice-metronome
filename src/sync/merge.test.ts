import { describe, expect, it } from 'vitest';
import { mergeSession, mergeSetState, newestWins } from './merge';
import { sessionSyncId } from './ids';
import type { SetState } from '../types';

describe('sessionSyncId', () => {
  it('is stable and distinguishes the set and exercise', () => {
    const base = {
      startTime: 1700000000000,
      mode: 'exercise' as const,
      exerciseSetId: 'stick-control',
      exerciseId: 'sc-01',
    };
    expect(sessionSyncId(base)).toBe(sessionSyncId({ ...base }));
    expect(sessionSyncId(base)).not.toBe(
      sessionSyncId({ ...base, exerciseSetId: 'other' }),
    );
    expect(sessionSyncId({ ...base, exerciseId: 'a/b' })).not.toContain('/');
  });

  it('works for Free sessions', () => {
    expect(sessionSyncId({ startTime: 5, mode: 'free' })).toBe(
      encodeURIComponent('5|free||'),
    );
  });
});

describe('newestWins', () => {
  it('takes the newer copy, deletes included, and keeps local on a tie', () => {
    const local = { notes: 'local', updatedAt: 2 };
    expect(newestWins(local, { notes: 'remote', updatedAt: 1 })).toBe(local);
    expect(newestWins(local, { notes: 'remote', updatedAt: 2 })).toBe(local);
    const deleted = { notes: '', updatedAt: 3, deleted: true };
    expect(mergeSession(local, deleted)).toBe(deleted);
    expect(newestWins(undefined, local)).toBe(local);
  });
});

describe('mergeSetState', () => {
  const base: SetState = {
    setId: 's',
    currentExerciseId: 'a',
    currentBpm: 80,
    sectionsCollapsed: {},
  };

  it('takes the newer position and merges hand-set tempos per exercise', () => {
    const local: SetState = {
      ...base,
      currentExerciseId: 'b',
      updatedAt: 10,
      manualBpm: { a: { bpm: 70, at: 5 }, b: { bpm: 90, at: 9 } },
    };
    const remote: SetState = {
      ...base,
      currentExerciseId: 'c',
      currentBpm: 100,
      updatedAt: 20,
      manualBpm: { a: { bpm: 75, at: 8 }, b: { bpm: 60, at: 1 } },
    };
    expect(mergeSetState(local, remote)).toEqual({
      ...remote,
      manualBpm: { a: { bpm: 75, at: 8 }, b: { bpm: 90, at: 9 } },
      updatedAt: 20,
    });
  });

  it('returns whichever side exists', () => {
    expect(mergeSetState(undefined, base)).toBe(base);
    expect(mergeSetState(base, undefined)).toBe(base);
  });
});
