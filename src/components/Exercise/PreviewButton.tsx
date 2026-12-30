import { Square, Volume2 } from 'lucide-react';
import { togglePreview, usePreviewStore } from '../../audio/preview';
import { useMetronomeStore } from '../../state/metronome';
import type { Exercise } from '../../types';
import { Button, cn } from '../ui';

interface PreviewButtonProps {
  exercise: Exercise;
  bpm: number;
  /** Compact round form for Library cards. */
  iconOnly?: boolean;
  className?: string;
}

/** Plays the exercise with drum sounds, without starting a session. Disabled
 *  while the metronome runs. */
export function PreviewButton({
  exercise,
  bpm,
  iconOnly = false,
  className,
}: PreviewButtonProps) {
  const playing = usePreviewStore((s) => s.playing === exercise);
  const busy = useMetronomeStore((s) => s.isPlaying);
  const Icon = playing ? Square : Volume2;
  const label = playing
    ? `Stop preview of ${exercise.name}`
    : `Hear ${exercise.name} at ${bpm} bpm`;

  return (
    <Button
      variant={iconOnly ? 'ghost' : 'secondary'}
      size="sm"
      disabled={busy}
      onClick={() => togglePreview(exercise, bpm)}
      aria-label={label}
      title={label}
      className={cn(
        'shrink-0',
        iconOnly && 'w-8 !px-0',
        playing && '!text-[color:var(--color-accent-text)]',
        className,
      )}
      icon={
        <Icon
          size={playing ? 13 : 16}
          className={playing ? 'fill-current' : undefined}
          aria-hidden
        />
      }
    >
      {iconOnly ? null : playing ? 'Stop' : 'Hear it'}
    </Button>
  );
}
