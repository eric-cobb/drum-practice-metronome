import { useModeStore } from '../../state/mode';
import { ModeToggle } from '../Practice/ModeToggle';
import { ExerciseSelector } from '../Practice/selector/ExerciseSelector';
import { FreeMode } from '../Practice/FreeMode';
import { ExerciseMode } from '../Practice/ExerciseMode';
import { ExerciseNav } from '../Practice/ExerciseNav';
import { InfoStrip } from '../Practice/InfoStrip';
import { TransportBar } from '../Practice/TransportBar';
import { CompletionToast } from '../Practice/CompletionToast';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { cn } from '../ui';

/** Practice view — the metronome (Studio). A page header (in Exercise mode the
 *  exercise title, which opens the selector, plus its details line; the mode
 *  toggle and prev/next on the right), then the Free or Exercise body. The
 *  brand mark lives in the sidebar, so there's no logo band here. */
export function PracticeView() {
  const mode = useModeStore((s) => s.mode);
  // Below `sm`, Exercise mode's play composition moves into a bar pinned above
  // the bottom nav. Rendered conditionally (not CSS-hidden) so there is only
  // ever one play button wired to the beat pulse and the tour.
  const phone = !useMediaQuery('(min-width: 640px)');

  return (
    <div className="relative h-full min-h-0">
      <CompletionToast />
      <div className="flex h-full min-h-0 flex-col overflow-auto">
        <header
          className={cn(
            'mx-auto flex w-full shrink-0 flex-col-reverse gap-3 px-4 pt-4',
            'sm:flex-row sm:items-end sm:justify-between sm:gap-6 sm:px-8 sm:pt-8',
            // Exercise mode runs full width (up to 1600px) so long notation has
            // room; the header matches it so the title lines up with the sheet.
            mode === 'exercise' ? 'max-w-[1600px]' : 'max-w-[1080px]',
          )}
        >
          <div className="flex min-w-0 flex-col gap-1.5">
            {mode === 'exercise' ? (
              <>
                <ExerciseSelector />
                <InfoStrip />
              </>
            ) : (
              <>
                <span className="text-xs text-fg-tertiary">Metronome</span>
                <h1 className="text-[1.3rem] font-semibold leading-tight tracking-[-0.02em] text-fg sm:text-[1.55rem]">
                  Free practice
                </h1>
              </>
            )}
          </div>
          <div className="flex shrink-0 items-center justify-between gap-2 sm:justify-end sm:pb-1">
            <ModeToggle />
            {mode === 'exercise' && <ExerciseNav />}
          </div>
        </header>
        {mode === 'exercise' ? <ExerciseMode phone={phone} /> : <FreeMode />}
        {phone && mode === 'exercise' && <TransportBar />}
      </div>
    </div>
  );
}
