import { BpmControl } from './BpmControl';
import { PlayControl } from './PlayControl';
import { RepControl } from './RepControl';
import { RepProgressBar } from './RepProgressBar';

/** Phone-only Exercise-mode transport (below `sm`): tempo ± · play · reps in one bar pinned
 *  just above the bottom nav, so the notation and the controls are on screen
 *  together. The rep progress runs along its top edge. */
export function TransportBar() {
  return (
    <div className="pointer-events-none sticky bottom-0 z-20 mt-auto px-3 pb-3 pt-6">
      {/* Soft fade so content scrolling under the bar doesn't end in a hard edge. */}
      <div
        className="absolute inset-x-0 bottom-0 top-0 bg-gradient-to-t from-[color:var(--transport-fade)] via-[color:var(--transport-fade)] to-transparent"
        aria-hidden
      />
      <div className="surface-elevated pointer-events-auto relative overflow-hidden rounded-[20px] border border-line shadow-[var(--shadow-popover)]">
        <RepProgressBar className="absolute inset-x-0 top-0 h-[3px] bg-fg/5" />
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-2 py-2.5">
          <div className="flex justify-start">
            <BpmControl variant="compact" placement="top" align="start" />
          </div>
          <PlayControl size="compact" />
          <div className="flex justify-end pr-2">
            <RepControl variant="compact" placement="top" align="end" />
          </div>
        </div>
      </div>
    </div>
  );
}
