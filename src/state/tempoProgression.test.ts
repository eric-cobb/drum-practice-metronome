import { describe, expect, it } from 'vitest';
import type { Session } from '../types';
import {
  lastCompletedSession,
  progressionBpm,
  PROGRESSION_STEP_BPM,
} from './tempoProgression';
import { BPM_MAX } from './metronome';

function s(startTime: number, extra: Partial<Session> = {}): Session {
  return {
    startTime,
    endTime: startTime + 60_000,
    durationSeconds: 60,
    mode: 'exercise',
    exerciseName: '',
    exerciseSetId: 'set',
    exerciseId: 'ex1',
    exerciseDisplayName: '#1',
    startBpm: 90,
    endBpm: 90,
    timeSignature: { numerator: 4, denominator: 4 },
    subdivision: 'eighth',
    barsPerRep: 2,
    targetReps: 20,
    repsCompleted: 20,
    dropoutConfig: null,
    rampConfig: null,
    completed: true,
    notes: '',
    ...extra,
  };
}

describe('lastCompletedSession', () => {
  it('picks the newest completed run of that exercise only', () => {
    const sessions = [
      s(1, { endBpm: 80 }),
      s(3, { endBpm: 92 }),
      s(4, { endBpm: 120, completed: false }), // stopped early
      s(5, { endBpm: 130, exerciseId: 'ex2' }), // other exercise
      s(6, { endBpm: 140, exerciseSetId: 'other' }), // other set
      s(7, { endBpm: 150, mode: 'free' }),
      s(2, { endBpm: 85 }),
    ];
    expect(lastCompletedSession(sessions, 'set', 'ex1')?.endBpm).toBe(92);
  });

  it('is null when never completed', () => {
    expect(
      lastCompletedSession([s(1, { completed: false })], 'set', 'ex1'),
    ).toBeNull();
  });
});

describe('progressionBpm', () => {
  it('adds the step to the last completed tempo', () => {
    expect(progressionBpm(s(1, { endBpm: 92 }))).toBe(
      92 + PROGRESSION_STEP_BPM,
    );
  });
  it('clamps to the maximum', () => {
    expect(progressionBpm(s(1, { endBpm: BPM_MAX - 1 }))).toBe(BPM_MAX);
  });
  it('is null without history', () => {
    expect(progressionBpm(null)).toBeNull();
  });
});
