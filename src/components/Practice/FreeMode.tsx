import { BpmControl } from './BpmControl';
import { PlayControl } from './PlayControl';
import { RepControl } from './RepControl';
import { RepProgressBar } from './RepProgressBar';
import { ConfigPills } from './ConfigPills';
import { cn } from '../ui';
import { AccentEditor } from './AccentEditor';
import { SessionNameCard } from './SessionNameCard';
import { TimingHud } from './TimingHud';
import { LadderNow } from './LadderNow';
import { LadderCard } from './LadderCard';
import { useMetronomeStore } from '../../state/metronome';
import { useLadderPlan } from './useLadderPlan';

/** Free-mode Practice body (DESIGN-v2 §5): the subdivision ladder's current step
 *  when one is on, the play composition (BPM · play · reps) centered, the
 *  config-pill row (with the ladder settings), then the accent editor and session name card. */
export function FreeMode() {
  const ladderOn = useMetronomeStore((s) => s.ladder !== null);
  const plan = useLadderPlan();
  // The per-beat accents don't apply when the ladder places its own.
  const beatAccents = !plan || plan.config.accent === 'beat';
  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col items-center gap-7 px-4 pb-8 pt-8 sm:gap-8 sm:px-8 sm:pt-10">
      {plan && <LadderNow plan={plan} />}
      <BpmControl variant="free" placement="bottom" />
      <PlayControl size="free" />
      <div className="flex flex-col items-center gap-2.5">
        <RepControl variant="free" placement="top" />
        <RepProgressBar />
      </div>
      <TimingHud />
      <ConfigPills />
      {ladderOn && <LadderCard />}
      <div className={cn('grid w-full gap-4', beatAccents && 'sm:grid-cols-2')}>
        {beatAccents && <AccentEditor />}
        <SessionNameCard />
      </div>
    </div>
  );
}
