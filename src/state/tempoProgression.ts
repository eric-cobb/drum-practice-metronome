// Tempo progression for exercises: start each exercise a little faster than
// the last time you completed it. Pure helpers; the exercise store and App
// wire them to the session log.

import type { ManualBpm, Session } from '../types';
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

/** Last completed + the step, clamped to the BPM range; null when the
 *  exercise has no completed run. */
export function progressionBpm(last: Session | null): number | null {
  if (!last) return null;
  return Math.min(
    BPM_MAX,
    Math.max(BPM_MIN, last.endBpm + PROGRESSION_STEP_BPM),
  );
}

/** The tempo an exercise should start at, or null to let the caller fall back
 *  (recommended tempo / the set's saved tempo):
 *  - a tempo set by hand wins if it's newer than the last completion;
 *  - otherwise last completed + the step;
 *  - a manual tempo with no completion at all also wins. */
export function startingBpm(
  last: Session | null,
  manual: ManualBpm | undefined,
): number | null {
  if (manual && (!last || manual.at > last.endTime)) return manual.bpm;
  return progressionBpm(last);
}
