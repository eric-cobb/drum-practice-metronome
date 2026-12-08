import { useExerciseStore, selectCurrentExercise } from '../../state/exercises';
import { NotationCard } from './NotationCard';
import { BpmControl } from './BpmControl';
import { PlayControl } from './PlayControl';
import { RepControl } from './RepControl';
import { RepProgressBar } from './RepProgressBar';
import { ExerciseNotesCard } from './ExerciseNotesCard';
import { TimingHud } from './TimingHud';

/** Exercise-mode Practice body (Studio): the notation on its paper sheet, the
 *  practice notes, then the transport (tempo · play · reps) on the page under
 *  a hairline, and the timing panel when a kit is scoring. */
export function ExerciseMode({ phone = false }: { phone?: boolean }) {
  const setComplete = useExerciseStore((s) => s.setComplete);
  const exercise = useExerciseStore(selectCurrentExercise);

  // The registry loads asynchronously; show a placeholder rather than a flash of
  // half-populated controls for an absent exercise.
  if (!exercise) {
    return (
      <div className="mx-auto flex w-full max-w-[1600px] items-center justify-center px-6 py-20">
        <p className="text-sm text-fg-tertiary">Loading exercise…</p>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-5 px-4 pb-6 pt-4 sm:gap-6 sm:px-8 sm:pt-6">
      {setComplete && (
        <div
          className="bg-accent-gradient-soft rounded-[8px] border border-[color:var(--color-accent)] px-4 py-2 text-center text-sm font-medium text-[color:var(--color-accent-text)]"
          role="status"
        >
          Set complete — every exercise done.
        </div>
      )}

      <NotationCard />
      <ExerciseNotesCard />

      {!phone && (
        <div className="mt-2 grid grid-cols-3 items-center gap-6 border-t border-line pt-7">
          <div className="flex justify-start">
            {/* Left cell, near the sidebar — open the dropdown rightward. */}
            <BpmControl variant="exercise" placement="top" align="start" />
          </div>
          <div className="flex justify-center">
            <PlayControl size="exercise" />
          </div>
          <div className="flex flex-col items-end gap-2.5">
            {/* Right cell, near the screen edge — open the dropdown leftward. */}
            <RepControl variant="exercise" placement="top" align="end" />
            <RepProgressBar />
          </div>
        </div>
      )}

      <TimingHud />
    </div>
  );
}
