import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  useExerciseStore,
  selectCurrentExerciseIndex,
} from '../../state/exercises';
import { useMetronomeStore } from '../../state/metronome';
import { cn } from '../ui';

const btn = cn(
  'grid h-8 w-8 place-items-center rounded-[8px] border border-line-strong text-fg-secondary',
  'transition-colors hover:bg-fg/[0.05] hover:text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-accent',
  'disabled:pointer-events-none disabled:opacity-35',
);

/** Previous / next exercise in the loaded set, beside the page title.
 *  Unavailable while playing (switching mid-run would reset the session). */
export function ExerciseNav() {
  const loadedSet = useExerciseStore((s) => s.loadedSet);
  const index = useExerciseStore(selectCurrentExerciseIndex);
  const next = useExerciseStore((s) => s.nextExercise);
  const prev = useExerciseStore((s) => s.previousExercise);
  const isPlaying = useMetronomeStore((s) => s.isPlaying);
  if (!loadedSet || index < 0) return null;

  return (
    <div className="flex gap-1.5">
      <button
        type="button"
        className={btn}
        onClick={() => prev()}
        disabled={isPlaying || index === 0}
        aria-label="Previous exercise"
      >
        <ChevronLeft size={16} strokeWidth={1.75} aria-hidden />
      </button>
      <button
        type="button"
        className={btn}
        onClick={() => next()}
        disabled={isPlaying || index >= loadedSet.exercises.length - 1}
        aria-label="Next exercise"
      >
        <ChevronRight size={16} strokeWidth={1.75} aria-hidden />
      </button>
    </div>
  );
}
