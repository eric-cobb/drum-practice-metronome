// Tempo progression for exercises: start each exercise a little faster than
// the last time you completed it. Pure helpers; the exercise store and App
// wire them to the session log.

import type { Session } from '../types';
import { BPM_MAX, BPM_MIN } from './metronome';

/** How much faster than the last completed tempo an exercise starts. */
export const PROGRESSION_STEP_BPM = 5;

/** The most recent session that completed this exercise at its target reps,
 *  or null if it has never been completed. */
export function lastCompletedSession(
  sessions: Session[],
  setId: string,
  exerciseId: string,
): Session | null {
  let best: Session | null = null;
  for (const s of sessions) {
    if (
      s.completed &&
      s.mode === 'exercise' &&
      s.exerciseSetId === setId &&
      s.exerciseId === exerciseId &&
      (best === null || s.startTime > best.startTime)
    ) {
      best = s;
    }
  }
  return best;
}

/** The tempo to start at: last completed + the step, clamped to the BPM range;
 *  null when the exercise has no completed run (caller falls back). */
export function progressionBpm(last: Session | null): number | null {
  if (!last) return null;
  return Math.min(
    BPM_MAX,
    Math.max(BPM_MIN, last.endBpm + PROGRESSION_STEP_BPM),
  );
}
