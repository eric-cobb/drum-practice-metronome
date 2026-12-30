import { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { ladderPlan } from '../../audio/ladder';
import { onSchedulerEvent } from '../../audio/scheduler';
import { useMetronomeStore } from '../../state/metronome';
import { useModeStore } from '../../state/mode';
import {
  useExerciseStore,
  selectCurrentExercise,
  selectIsLastExercise,
} from '../../state/exercises';
import { useMidiStore } from '../../state/midi';
import { livePocketPct, useTrackingStore } from '../../tracking/tracker';
import { cn } from '../ui';

interface Moment {
  id: number;
  title: string;
  detail: string;
  timing: string | null;
}

const SHOW_MS = 3200;
const OUT_MS = 220;

/** Minimum timed hits before a run's timing is worth quoting (matches the
 *  per-session summary threshold). */
const MIN_TIMED = 8;

function timingLine(): string | null {
  const midi = useMidiStore.getState();
  if (midi.status !== 'ready' || !midi.trackingEnabled) return null;
  const t = useTrackingStore.getState();
  if (t.timed < MIN_TIMED) return null;
  const pocket = livePocketPct(t);
  const mean = Math.round(t.meanOffsetMs);
  const feel =
    Math.abs(mean) <= 3
      ? 'on the grid'
      : mean > 0
        ? `${mean} ms late`
        : `${-mean} ms early`;
  return `${pocket ?? 0}% in the pocket · ${feel}`;
}

/** The "you finished" moment: when a run reaches its target reps, a small card
 *  drops in at the top of the Practice view with the reps, tempo and (with a
 *  kit) how it felt, then fades after ~3 s. In Exercise mode it spans the
 *  pause before the next exercise loads. Starting again dismisses it. */
export function CompletionToast() {
  const [moment, setMoment] = useState<Moment | null>(null);
  const [leaving, setLeaving] = useState(false);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    const clear = () => {
      timers.current.forEach((id) => window.clearTimeout(id));
      timers.current = [];
    };
    const off = onSchedulerEvent((event) => {
      if (event.type === 'start') {
        clear();
        setMoment(null);
        return;
      }
      if (event.type !== 'complete') return;

      const { bpm, targetReps, ladder, timeSignature } =
        useMetronomeStore.getState();
      const steps = ladderPlan(ladder, timeSignature)?.steps.length;
      const exercise = useModeStore.getState().mode === 'exercise';
      const ex = useExerciseStore.getState();
      const current = selectCurrentExercise(ex);
      const lastOfSet = exercise && selectIsLastExercise(ex);

      clear();
      setLeaving(false);
      setMoment({
        id: Date.now(),
        title: lastOfSet
          ? 'Set complete'
          : exercise && current
            ? `${current.name} done`
            : steps
              ? 'Ladder complete'
              : 'Session complete',
        detail: steps
          ? `${steps} step${steps === 1 ? '' : 's'} at ${bpm} bpm`
          : `${targetReps} reps at ${bpm} bpm`,
        timing: timingLine(),
      });
      timers.current.push(
        window.setTimeout(() => setLeaving(true), SHOW_MS),
        window.setTimeout(() => setMoment(null), SHOW_MS + OUT_MS),
      );
    });
    return () => {
      off();
      clear();
    };
  }, []);

  return (
    <div
      className="pointer-events-none absolute inset-x-0 top-4 z-40 flex justify-center px-4"
      role="status"
      aria-live="polite"
    >
      {moment && (
        <div
          key={moment.id}
          className={cn(
            'surface-popover pointer-events-auto flex items-center gap-3.5 rounded-[16px] py-3 pl-3 pr-5',
            leaving ? 'toast-out' : 'toast-in',
          )}
        >
          <span className="relative grid h-9 w-9 shrink-0 place-items-center">
            <span
              className="ring-out absolute inset-0 rounded-full border-2 border-[color:var(--color-accent)]"
              aria-hidden
            />
            <span className="check-pop grid h-9 w-9 place-items-center rounded-full bg-[color:var(--color-accent)] text-white">
              <Check size={18} strokeWidth={2.5} aria-hidden />
            </span>
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-sm font-semibold text-fg">
              {moment.title}
            </span>
            <span className="text-xs tabular-nums text-fg-secondary">
              {moment.detail}
              {moment.timing && <> · {moment.timing}</>}
            </span>
          </span>
        </div>
      )}
    </div>
  );
}
