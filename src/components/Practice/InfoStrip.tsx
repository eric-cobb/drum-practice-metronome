import {
  useExerciseStore,
  selectCurrentExercise,
  selectCurrentSection,
} from '../../state/exercises';
import { SUBDIVISION_LABELS, formatTimeSignature } from '../../types';
import { cn } from '../ui';

/** Exercise details under the page title (Studio): time signature,
 *  subdivision, count-in and section as one quiet line, dot-separated.
 *  Read-only (the exercise determines these). */
export function InfoStrip() {
  const exercise = useExerciseStore(selectCurrentExercise);
  const section = useExerciseStore(selectCurrentSection);
  const countInEnabled = useExerciseStore((s) => s.countInEnabled);
  const countInBars = useExerciseStore((s) => s.countInBars);

  if (!exercise) return null;

  // The section is dropped on phones: it's in the selector, and a wrapped
  // second line would start with a stray separator dot.
  const items: { text: string; phoneHidden?: boolean }[] = [
    { text: formatTimeSignature(exercise.timeSignature) },
    { text: `${SUBDIVISION_LABELS[exercise.subdivision]} notes` },
    {
      text: countInEnabled
        ? `${countInBars} bar${countInBars === 1 ? '' : 's'} count-in`
        : 'No count-in',
    },
    ...(section?.title ? [{ text: section.title, phoneHidden: true }] : []),
  ];

  return (
    <ul
      className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-fg-secondary"
      aria-label="Exercise details"
    >
      {items.map((item, i) => (
        <li
          key={item.text}
          className={cn(
            'flex items-center gap-2.5',
            item.phoneHidden && 'max-sm:hidden',
          )}
        >
          {i > 0 && (
            <span className="h-1 w-1 rounded-full bg-fg-muted" aria-hidden />
          )}
          {item.text}
        </li>
      ))}
    </ul>
  );
}
