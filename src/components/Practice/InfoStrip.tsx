import {
  useExerciseStore,
  selectCurrentExercise,
  selectCurrentSection,
} from '../../state/exercises';
import { SUBDIVISION_LABELS, formatTimeSignature } from '../../types';
import { useMemo } from 'react';
import { CircleCheck } from 'lucide-react';
import { cn } from '../ui';
import { useSessionStore } from '../../state/sessions';
import { lastCompletedSession } from '../../state/tempoProgression';
import { formatRelative } from '../History/format';

/** Exercise details under the page title (Studio): time signature,
 *  subdivision, count-in and section as one quiet line, dot-separated, plus a
 *  "last completed" chip when this exercise has been completed before (the
 *  tempo then starts 5 bpm above it — see tempoProgression.ts). */
export function InfoStrip() {
  const exercise = useExerciseStore(selectCurrentExercise);
  const section = useExerciseStore(selectCurrentSection);
  const countInEnabled = useExerciseStore((s) => s.countInEnabled);
  const countInBars = useExerciseStore((s) => s.countInBars);
  const setId = useExerciseStore((s) => s.loadedSet?.id ?? null);
  const sessions = useSessionStore((s) => s.sessions);
  const last = useMemo(
    () =>
      setId && exercise
        ? lastCompletedSession(sessions, setId, exercise.id)
        : null,
    [sessions, setId, exercise],
  );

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
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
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
      {last && (
        <span
          className="inline-flex items-center gap-1.5 rounded-full bg-fg/[0.06] px-2.5 py-0.5 text-xs tabular-nums text-fg-secondary"
          title={`Completed ${new Date(last.endTime).toLocaleString()} — today's run starts 5 bpm faster`}
        >
          <CircleCheck
            size={13}
            strokeWidth={2}
            className="text-[color:var(--color-accent-text)]"
            aria-hidden
          />
          Last completed {last.endBpm} bpm
          <span className="text-fg-muted">
            · {formatRelative(last.endTime, Date.now())}
          </span>
        </span>
      )}
    </div>
  );
}
