import { useExerciseStore, selectCurrentExercise } from '../../state/exercises';

/** The exercise's practice notes (Studio): a plain paragraph under the
 *  notation sheet, no card. Renders nothing when the exercise has none. */
export function ExerciseNotesCard() {
  const exercise = useExerciseStore(selectCurrentExercise);
  if (!exercise?.notes) return null;

  return (
    <p className="max-w-[68ch] text-sm leading-relaxed text-fg-secondary">
      {exercise.notes}
    </p>
  );
}
