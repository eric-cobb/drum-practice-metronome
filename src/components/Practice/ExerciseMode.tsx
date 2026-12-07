import { useExerciseStore, selectCurrentExercise } from '../../state/exercises';
import { NotationCard } from './NotationCard';
import { InfoStrip } from './InfoStrip';
import { BpmControl } from './BpmControl';
import { PlayControl } from './PlayControl';
import { RepControl } from './RepControl';
import { RepProgressBar } from './RepProgressBar';
import { ExerciseNotesCard } from './ExerciseNotesCard';
import { TimingHud } from './TimingHud';

/** Exercise-mode Practice body (DESIGN-v2 §5): notation canvas, info strip, the
 *  play composition (BPM · play · reps), and the exercise notes card. */
export function ExerciseMode() {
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
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 px-6 py-8">
      {setComplete && (
        <div
          className="bg-accent-gradient-soft rounded-[12px] border border-[color:var(--color-accent)] px-4 py-2 text-center text-sm font-medium text-[color:var(--color-accent-text)]"
          role="status"
        >
          Set complete — every exercise done.
        </div>
      )}

      <NotationCard />
      <InfoStrip />

      <div className="grid grid-cols-1 items-center gap-6 sm:grid-cols-3">
        <div className="flex justify-center sm:justify-start">
          {/* Left cell, near the sidebar — open the dropdown rightward. */}
          <BpmControl variant="exercise" placement="top" align="start" />
        </div>
        <div className="flex justify-center">
          <PlayControl size="exercise" />
        </div>
        <div className="flex flex-col items-center gap-2.5 sm:items-end">
          {/* Right cell, near the screen edge — open the dropdown leftward. */}
          <RepControl variant="exercise" placement="top" align="end" />
          <RepProgressBar />
        </div>
      </div>

      <TimingHud />
      <ExerciseNotesCard />
    </div>
  );
}
