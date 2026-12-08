import type { Ref } from 'react';
import { ChevronDown } from 'lucide-react';
import {
  useExerciseStore,
  selectCurrentExercise,
  selectCurrentExerciseIndex,
} from '../../state/exercises';
import { cn } from '../ui';

interface CurrentExercisePillProps {
  anchorRef: Ref<HTMLButtonElement>;
  expanded: boolean;
  onClick: () => void;
}

/** The Exercise-mode page title (Studio): "Set · n of N" over the exercise
 *  name, with a chevron. It is the trigger for the exercise selector;
 *  ExerciseSelector owns the open state + overlay. */
export function CurrentExercisePill({
  anchorRef,
  expanded,
  onClick,
}: CurrentExercisePillProps) {
  const loadedSet = useExerciseStore((s) => s.loadedSet);
  const index = useExerciseStore(selectCurrentExerciseIndex);
  const exercise = useExerciseStore(selectCurrentExercise);

  return (
    <button
      ref={anchorRef}
      type="button"
      data-tour="exercise-pill"
      onClick={onClick}
      disabled={!loadedSet || !exercise}
      aria-haspopup="dialog"
      aria-expanded={expanded}
      aria-label="Current exercise — open selector"
      className={cn(
        'group -mx-2 flex min-w-0 max-w-full flex-col items-start rounded-[8px] px-2 py-1 text-left',
        'transition-colors duration-[120ms] hover:bg-fg/[0.04] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent',
      )}
    >
      {loadedSet && exercise ? (
        <>
          <span className="max-w-full truncate text-xs text-fg-tertiary">
            {loadedSet.title} · {index + 1} of {loadedSet.exercises.length}
          </span>
          <span className="flex min-w-0 max-w-full items-center gap-2">
            <span className="truncate text-[1.3rem] font-semibold leading-tight tracking-[-0.02em] text-fg sm:text-[1.55rem]">
              {exercise.name}
            </span>
            <ChevronDown
              size={18}
              strokeWidth={1.75}
              className={cn(
                'shrink-0 text-fg-tertiary transition-transform group-hover:text-fg-secondary',
                expanded && 'rotate-180',
              )}
              aria-hidden
            />
          </span>
        </>
      ) : (
        <span className="text-sm text-fg-muted">Loading…</span>
      )}
    </button>
  );
}
