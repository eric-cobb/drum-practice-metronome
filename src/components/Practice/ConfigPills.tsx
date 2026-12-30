import { useMetronomeStore } from '../../state/metronome';
import { Card, cn } from '../ui';
import { TimeSignaturePill } from './TimeSignaturePill';
import { SubdivisionPill } from './SubdivisionPill';
import { DropoutPill } from './DropoutPill';
import { RampPill } from './RampPill';
import { LadderPill } from './LadderPill';

/** Free-mode config-pill row (DESIGN-v2 §6): an 84px card holding the pills —
 *  time signature, subdivision, dropout, tempo ramp, and subdivision ladder. These define the
 *  session, so they're locked while the click is playing (`inert` — truly
 *  non-interactive, not just dimmed); stop to reconfigure. Tempo and reps stay
 *  live elsewhere. */
export function ConfigPills() {
  const isPlaying = useMetronomeStore((s) => s.isPlaying);

  return (
    <Card
      surface="card"
      data-tour="config-pills"
      inert={isPlaying}
      className={cn(
        'flex min-h-[84px] flex-wrap items-center justify-center gap-2 px-3 py-3 transition-opacity duration-200',
        isPlaying ? 'opacity-40' : 'opacity-100',
      )}
    >
      <TimeSignaturePill />
      <SubdivisionPill />
      <DropoutPill />
      <RampPill />
      <LadderPill />
    </Card>
  );
}
