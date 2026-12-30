import { ladderPlan, type LadderPlan } from '../../audio/ladder';
import { useMetronomeStore } from '../../state/metronome';

/** The subdivision ladder in effect, or null (off, or it doesn't fit the time
 *  signature). */
export function useLadderPlan(): LadderPlan | null {
  return useMetronomeStore((s) => ladderPlan(s.ladder, s.timeSignature));
}
