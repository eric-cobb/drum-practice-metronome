import { useMetronomeStore } from '../../state/metronome';
import { PreviewButton } from '../Exercise/PreviewButton';
import { useExerciseStore, selectCurrentExercise } from '../../state/exercises';

/** Under the notation sheet (Studio, no card): a button to hear the exercise at
 *  the current tempo, and its practice notes when it has any. */
export function ExerciseNotesCard() {
  const exercise = useExerciseStore(selectCurrentExercise);
  const bpm = useMetronomeStore((s) => s.bpm);
  if (!exercise) return null;

  return (
    <div className="flex flex-col items-start gap-3 sm:flex-row sm:gap-5">
      <PreviewButton exercise={exercise} bpm={bpm} />
      {exercise.notes && (
        <p className="text-sm leading-relaxed text-fg-secondary sm:pt-1">
          {exercise.notes}
        </p>
      )}
    </div>
  );
}
