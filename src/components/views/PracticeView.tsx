import { useModeStore } from '../../state/mode';
import { ModeToggle } from '../Practice/ModeToggle';
import { ExerciseSelector } from '../Practice/selector/ExerciseSelector';
import { FreeMode } from '../Practice/FreeMode';
import { ExerciseMode } from '../Practice/ExerciseMode';
import { TransportBar } from '../Practice/TransportBar';
import { useMediaQuery } from '../../hooks/useMediaQuery';

/** Practice view — the metronome (DESIGN-v2 §5). Rebuilt on the v2 primitives in
 *  Stage 3. A centered brand wordmark band sits on top, then a 48px bar carries
 *  the mode toggle (and, in Exercise mode, the current-exercise pill); the body
 *  is the Free or Exercise composition. The audio engine, scheduler, and stores
 *  are unchanged — only the surrounding UI. */
export function PracticeView() {
  const mode = useModeStore((s) => s.mode);
  // Below `sm`, Exercise mode's play composition moves into a bar pinned above the bottom
  // nav. Rendered conditionally (not CSS-hidden) so there is only ever one
  // play button wired to the beat pulse and the tour.
  const phone = !useMediaQuery('(min-width: 640px)');

  return (
    <div className="flex h-full flex-col">
      {/* Brand wordmark — its own centered band at the top, in both modes, so it
          has room and never collides with the controls. Theme-swapped: the
          dark-text art on light surfaces, the light-text art on dark. */}
      <div className="hidden shrink-0 items-center justify-center px-6 pb-2 pt-6 sm:flex">
        <img
          src="/inthepocket_light.png"
          alt="InThePocket"
          className="h-11 w-auto sm:h-12 dark:hidden"
          draggable={false}
        />
        <img
          src="/inthepocket_dark.png"
          alt="InThePocket"
          className="hidden h-11 w-auto sm:h-12 dark:block"
          draggable={false}
        />
      </div>
      {/* Phones: a compact brand mark + mode toggle on one row, and the current
          exercise on its own full-width row so its name isn't truncated. */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2.5 px-4 pb-1 pt-3 sm:h-12 sm:flex-nowrap sm:px-6 sm:py-0">
        <img
          src="/inthepocket_light.png"
          alt="InThePocket"
          className="h-7 w-auto sm:hidden dark:hidden"
          draggable={false}
        />
        <img
          src="/inthepocket_dark.png"
          alt="InThePocket"
          className="hidden h-7 w-auto max-sm:dark:block"
          draggable={false}
        />
        <ModeToggle />
        {mode === 'exercise' && (
          <div className="flex w-full min-w-0 sm:w-auto">
            <ExerciseSelector />
          </div>
        )}
      </header>
      <div className="flex min-h-0 flex-1 flex-col overflow-auto">
        {mode === 'exercise' ? <ExerciseMode phone={phone} /> : <FreeMode />}
        {phone && mode === 'exercise' && <TransportBar />}
      </div>
    </div>
  );
}
