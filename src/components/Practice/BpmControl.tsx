import { useCallback, useEffect, useRef } from 'react';
import { Minus, Plus } from 'lucide-react';
import { useMetronomeStore, BPM_MIN, BPM_MAX } from '../../state/metronome';
import { Popover, cn } from '../ui';

const stepButton =
  'flex h-9 w-9 items-center justify-center rounded-[8px] text-lg text-fg ' +
  'surface-deep hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent';

/** BPM dropdown (DESIGN-v2): editable number, slider, ± (Shift = ±5). Tap tempo
 *  is Phase 9. */
function BpmPopoverBody() {
  const bpm = useMetronomeStore((s) => s.bpm);
  const setBpm = useMetronomeStore((s) => s.setBpm);
  const nudgeBpm = useMetronomeStore((s) => s.nudgeBpm);
  const tapTempo = useMetronomeStore((s) => s.tapTempo);

  return (
    <div className="flex w-60 flex-col items-center gap-3">
      <input
        type="number"
        min={BPM_MIN}
        max={BPM_MAX}
        value={bpm}
        onChange={(e) => setBpm(Number(e.target.value))}
        aria-label="Beats per minute"
        className="w-full bg-transparent text-center text-5xl font-medium tabular-nums text-fg focus:outline-none"
      />
      <input
        type="range"
        min={BPM_MIN}
        max={BPM_MAX}
        value={bpm}
        onChange={(e) => setBpm(Number(e.target.value))}
        aria-label="Tempo slider"
        className="w-full accent-[var(--color-accent)]"
      />
      <div className="flex items-center gap-3">
        <button
          type="button"
          className={stepButton}
          onClick={(e) => nudgeBpm(e.shiftKey ? -5 : -1)}
          aria-label="Decrease tempo"
        >
          −
        </button>
        <span className="text-xs text-fg-muted">Shift = ±5</span>
        <button
          type="button"
          className={stepButton}
          onClick={(e) => nudgeBpm(e.shiftKey ? 5 : 1)}
          aria-label="Increase tempo"
        >
          ＋
        </button>
      </div>
      <button
        type="button"
        onClick={tapTempo}
        className="surface-deep h-9 w-full rounded-[10px] text-sm font-medium text-fg hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        Tap tempo
      </button>
      <span className="text-[11px] text-fg-muted">Tap 4 times, or press T</span>
    </div>
  );
}

interface BpmControlProps {
  /** 'free' → 56px numerals; 'exercise' → 48px (DESIGN-v2 §4); 'compact' →
   *  the phone transport bar. */
  variant?: 'free' | 'exercise' | 'compact';
  placement?: 'top' | 'bottom';
  align?: 'start' | 'center' | 'end';
}

const NUMERAL: Record<NonNullable<BpmControlProps['variant']>, string> = {
  free: 'text-[56px] min-w-[2.2ch]',
  exercise: 'text-[48px] min-w-[2.2ch]',
  compact: 'text-[30px] min-w-[2.1ch]',
};

/** Press-and-hold repeat for the ± steppers: one step on press, then after a
 *  short delay it repeats and speeds up. Shift = ±5. */
function useHoldRepeat(step: (delta: number) => void) {
  const timer = useRef<number | null>(null);
  const stopRepeat = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => stopRepeat, [stopRepeat]);

  return (delta: number) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      const d = e.shiftKey ? delta * 5 : delta;
      step(d);
      let interval = 140;
      const tick = () => {
        step(d);
        interval = Math.max(45, interval * 0.88);
        timer.current = window.setTimeout(tick, interval);
      };
      timer.current = window.setTimeout(tick, 380);
    },
    onPointerUp: stopRepeat,
    onPointerLeave: stopRepeat,
    onPointerCancel: stopRepeat,
    // Keyboard activation (Enter/Space) arrives as a click with detail 0.
    onClick: (e: React.MouseEvent) => {
      if (e.detail === 0) step(e.shiftKey ? delta * 5 : delta);
    },
  });
}

/** Large clickable BPM with a small-caps label and ± steppers either side
 *  (hold to repeat). The number opens the BPM dropdown (slider, typing, tap). */
export function BpmControl({
  variant = 'free',
  placement = 'bottom',
  align = 'center',
}: BpmControlProps) {
  const bpm = useMetronomeStore((s) => s.bpm);
  const nudgeBpm = useMetronomeStore((s) => s.nudgeBpm);
  const hold = useHoldRepeat(nudgeBpm);
  const compact = variant === 'compact';

  const stepper = cn(
    'grid shrink-0 place-items-center rounded-full text-fg-secondary select-none touch-none',
    'surface-deep border border-line transition active:scale-90 hover:text-fg hover:brightness-110',
    'focus:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none',
    compact ? 'h-10 w-10' : 'h-9 w-9',
  );

  return (
    <div data-tour="bpm" className="flex flex-col items-center gap-1">
      {!compact && (
        <span className="text-[10px] font-medium uppercase tracking-[0.1em] text-fg-tertiary">
          Tempo
        </span>
      )}
      <div className={cn('flex items-center', compact ? 'gap-1' : 'gap-2')}>
        <button type="button" aria-label="Decrease tempo" className={stepper} {...hold(-1)}>
          <Minus size={compact ? 18 : 16} strokeWidth={2} aria-hidden />
        </button>
        <Popover
          placement={placement}
          align={align}
          label="Tempo"
          widthClass="w-auto"
          trigger={({ toggle }) => (
            <button
              type="button"
              data-popover-trigger
              onClick={toggle}
              aria-label={`Tempo ${bpm} beats per minute — open tempo settings`}
              className={cn(
                'flex flex-col items-center rounded-[10px] px-1 font-medium leading-none tabular-nums text-fg',
                'hover:text-[color:var(--color-accent-text)] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                NUMERAL[variant],
              )}
            >
              <span aria-live="polite">{bpm}</span>
              {compact && (
                <span className="mt-0.5 text-[9px] font-medium uppercase tracking-[0.12em] text-fg-tertiary">
                  BPM
                </span>
              )}
            </button>
          )}
        >
          {() => <BpmPopoverBody />}
        </Popover>
        <button type="button" aria-label="Increase tempo" className={stepper} {...hold(1)}>
          <Plus size={compact ? 18 : 16} strokeWidth={2} aria-hidden />
        </button>
      </div>
    </div>
  );
}
