import { BpmControl } from './BpmControl';
import { PlayControl } from './PlayControl';
import { RepControl } from './RepControl';
import { RepProgressBar } from './RepProgressBar';

/** Phone-only Exercise-mode transport (below `sm`): tempo ± · play · reps in a
 *  flat bar pinned just above the bottom nav, so the notation and the controls
 *  are on screen together. Rep progress runs along its top hairline. */
export function TransportBar() {
  return (
    <div className="sticky bottom-0 z-20 mt-auto border-t border-line bg-[color:var(--transport-fade)]">
      <RepProgressBar className="absolute inset-x-0 -top-px h-[2px] bg-transparent" />
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 py-3">
        <div className="flex justify-start">
          <BpmControl variant="compact" placement="top" align="start" />
        </div>
        <PlayControl size="compact" />
        <div className="flex justify-end pr-1">
          <RepControl variant="compact" placement="top" align="end" />
        </div>
      </div>
    </div>
  );
}
