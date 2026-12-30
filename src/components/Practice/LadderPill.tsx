import { useMetronomeStore } from '../../state/metronome';
import { loadLadder } from '../../state/ladderConfig';
import { ConfigPill } from './ConfigPill';

/** Turns the subdivision ladder on and off (SPEC §6a). Its settings open as a
 *  card below the pills: too much for a dropdown. */
export function LadderPill() {
  const on = useMetronomeStore((s) => s.ladder !== null);
  const setLadder = useMetronomeStore((s) => s.setLadder);

  return (
    <ConfigPill
      label="Ladder"
      value={on ? 'On' : 'Off'}
      active={on}
      chevron={false}
      aria-pressed={on}
      title="Climb through the subdivisions at a fixed tempo"
      onClick={() => setLadder(on ? null : loadLadder())}
    />
  );
}
