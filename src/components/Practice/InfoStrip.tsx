import {
  useExerciseStore,
  selectCurrentExercise,
  selectCurrentSection,
} from '../../state/exercises';
import { SUBDIVISION_LABELS, formatTimeSignature } from '../../types';
import { Card } from '../ui';

function Cell({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col items-center justify-center gap-0.5 px-2 py-2 sm:flex-1 sm:py-0">
      <span className="whitespace-nowrap text-[10px] font-medium uppercase tracking-[0.1em] text-fg-tertiary">
        {label}
      </span>
      <span className="max-w-full truncate text-xs font-medium text-fg">{value}</span>
    </div>
  );
}

/** Exercise-mode info strip below the notation (DESIGN-v2 §6): time
 *  signature, subdivision, count-in and section, in a 48px row split by
 *  hairlines (a 2×2 grid on phones). Read-only (the exercise determines these). */
export function InfoStrip() {
  const exercise = useExerciseStore(selectCurrentExercise);
  const section = useExerciseStore(selectCurrentSection);
  const countInEnabled = useExerciseStore((s) => s.countInEnabled);
  const countInBars = useExerciseStore((s) => s.countInBars);

  if (!exercise) return null;

  const countIn = countInEnabled
    ? `${countInBars} bar${countInBars === 1 ? '' : 's'}`
    : 'Off';

  return (
    // Phones: a 2×2 grid (four cells don't fit across 375px without clipping
    // the section name). sm+: the 48px single row with hairline separators.
    <Card
      surface="card"
      className="grid grid-cols-2 divide-fg/10 max-sm:[&>*:nth-child(-n+2)]:border-b max-sm:[&>*:nth-child(odd)]:border-r max-sm:[&>*]:border-fg/10 sm:flex sm:h-12 sm:items-stretch sm:divide-x"
    >
      <Cell label="Time sig" value={formatTimeSignature(exercise.timeSignature)} />
      <Cell label="Subdivision" value={SUBDIVISION_LABELS[exercise.subdivision]} />
      <Cell label="Count-in" value={countIn} />
      <Cell label="Section" value={section?.title ?? '—'} />
    </Card>
  );
}
