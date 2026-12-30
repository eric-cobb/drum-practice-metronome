import type { CSSProperties } from 'react';
import { Check, Diamond } from 'lucide-react';
import type { Exercise, ExerciseProgress } from '../../types';
import type { ItemGlance } from '../../tracking/trends';
import { cn } from '../ui';
import { tileStateFor } from '../Practice/selector/tileState';
import { PreviewButton } from '../Exercise/PreviewButton';
import { NotationPreview } from './NotationPreview';

interface LibraryCardProps {
  exercise: Exercise;
  progress: ExerciseProgress | null;
  defaultBpm: number;
  isCurrent: boolean;
  onClick: () => void;
  /** Latest tempo and latest tracked pocket %, when the exercise has history. */
  glance?: ItemGlance | null;
  /** Position in its section, for the entrance stagger. */
  index?: number;
}

// Studio: state reads through the border, with a faint accent wash only on
// the current exercise. No gradients.
const STATE_STYLE: Record<
  string,
  { borderWidth: string; borderColor: string; tint?: string }
> = {
  default: { borderWidth: '1px', borderColor: 'var(--border-visible)' },
  attempted: { borderWidth: '1px', borderColor: 'var(--border-accent)' },
  completed: {
    borderWidth: '1px',
    borderColor: 'color-mix(in srgb, var(--color-accent) 45%, transparent)',
  },
  mastered: {
    borderWidth: '1px',
    borderColor: 'color-mix(in srgb, var(--color-gold) 60%, transparent)',
  },
  current: {
    borderWidth: '1.5px',
    borderColor: 'var(--color-accent)',
    tint: 'color-mix(in srgb, var(--color-accent) 7%, transparent)',
  },
};

/** Status line shown in the card footer. */
function statusText(state: string, progress: ExerciseProgress | null): string {
  switch (state) {
    case 'current':
      return 'Current exercise';
    case 'mastered':
      return `Mastered · best ${progress?.bestBpm ?? 0} bpm`;
    case 'completed':
      return `Completed · best ${progress?.bestBpm ?? 0} bpm`;
    case 'attempted':
      return `In progress · ${progress?.totalSessions ?? 0} session${progress?.totalSessions === 1 ? '' : 's'}`;
    default:
      return 'Not attempted';
  }
}

/** Detailed exercise card in the Library grid (DESIGN-v2 §6): a large tile with
 *  a notation preview, completion-aware border/tint, and a status footer.
 *  Tapping it jumps to that exercise in the Practice view; the speaker button
 *  plays it in place. */
export function LibraryCard({
  exercise,
  progress,
  defaultBpm,
  isCurrent,
  onClick,
  glance = null,
  index = 0,
}: LibraryCardProps) {
  const state = tileStateFor(progress, defaultBpm, isCurrent);
  const s = STATE_STYLE[state];
  const style: CSSProperties = {
    borderWidth: s.borderWidth,
    borderColor: s.borderColor,
  };

  return (
    // The preview button sits beside the card button, not inside it: nested
    // buttons are invalid and unreachable by keyboard.
    <div
      style={{ ['--i' as string]: index }}
      className="rise-in relative transition-transform duration-[160ms] hover:-translate-y-0.5 motion-reduce:hover:translate-y-0"
    >
      <button
        type="button"
        onClick={onClick}
        aria-current={isCurrent ? 'true' : undefined}
        aria-label={`Exercise ${exercise.number}: ${exercise.name} — ${statusText(state, progress)}`}
        style={style}
        className={cn(
          'surface-tile relative flex h-full w-full flex-col gap-2.5 overflow-hidden rounded-[16px] p-4 text-left',
          'transition-[filter] duration-[160ms] hover:brightness-110',
          'focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-transparent',
        )}
      >
        {s.tint && (
          <span
            className="pointer-events-none absolute inset-0 rounded-[16px]"
            style={{ background: s.tint }}
            aria-hidden
          />
        )}

        <div className="relative flex items-center justify-between gap-2 pr-9">
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="text-lg font-medium tabular-nums text-fg">
              #{exercise.number}
            </span>
            <span className="truncate text-sm text-fg-secondary">
              {exercise.name}
            </span>
          </span>
          {state === 'mastered' && (
            <Diamond
              size={14}
              className="shrink-0 fill-gold text-gold"
              aria-hidden
            />
          )}
          {state === 'completed' && (
            <Check
              size={15}
              strokeWidth={2.5}
              className="shrink-0 text-accent"
              aria-hidden
            />
          )}
        </div>

        <div className="paper relative rounded-[8px] px-1 py-0.5">
          <NotationPreview exercise={exercise} />
        </div>

        <div className="relative flex items-center justify-between gap-2 text-xs">
          <span
            className={cn(
              'truncate',
              state === 'mastered' ? 'text-gold-text' : 'text-fg-tertiary',
            )}
          >
            {statusText(state, progress)}
          </span>
          <span className="flex shrink-0 items-center gap-2 tabular-nums text-fg-muted">
            {glance?.pocketPct != null && (
              <span
                className="text-fg-secondary"
                title="Pocket % on your most recent tracked session"
              >
                {glance.pocketPct}% pocket
              </span>
            )}
            {glance ? (
              <span title="Tempo of your most recent session">
                {glance.lastBpm} bpm
              </span>
            ) : (
              exercise.recommendedBpm && (
                <span>{exercise.recommendedBpm} bpm</span>
              )
            )}
          </span>
        </div>
      </button>
      <PreviewButton
        exercise={exercise}
        bpm={exercise.recommendedBpm ?? defaultBpm}
        iconOnly
        className="absolute right-2.5 top-3.5"
      />
    </div>
  );
}
