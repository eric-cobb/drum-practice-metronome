import { useEffect, useRef } from 'react';
import { ladderAt, ladderBar, type LadderPlan } from '../../audio/ladder';
import { onSchedulerEvent } from '../../audio/scheduler';
import { useMetronomeStore } from '../../state/metronome';
import { LADDER_RUNGS, LADDER_RUNG_LABELS } from '../../types';
import { Card, cn } from '../ui';

const barsText = (n: number) => `${n} bar${n === 1 ? '' : 's'}`;

/** Where you are on the subdivision ladder: the climb as a staircase, the
 *  current step and the one after it, and this bar's notes with sticking and
 *  accents. Shows the first step while stopped. */
export function LadderNow({ plan }: { plan: LadderPlan }) {
  const isPlaying = useMetronomeStore((s) => s.isPlaying);
  const countingIn = useMetronomeStore((s) => s.countIn !== null);
  const bar = useMetronomeStore((s) => s.currentBar);
  const accents = useMetronomeStore((s) => s.accentPattern);
  const notesRef = useRef<HTMLDivElement>(null);

  const at = ladderAt(plan, isPlaying ? bar : 0);
  const { step } = at;
  const next = plan.steps[at.stepIndex + 1];
  const groups = ladderBar(plan, at, accents);
  const climb = plan.steps
    .map((s, i) => ({ ...s, i }))
    .filter((s) => s.sticking === step.sticking);

  // Light the current note straight on the DOM, like the notation cursor: up to
  // 30 a second is too many for React renders.
  useEffect(() => {
    const clear = () =>
      notesRef.current
        ?.querySelectorAll('[data-active]')
        .forEach((el) => el.removeAttribute('data-active'));
    const off = onSchedulerEvent((e) => {
      clear();
      if (e.type !== 'note') return;
      notesRef.current
        ?.querySelector(`[data-note="${e.noteIndexInBar}"]`)
        ?.setAttribute('data-active', '');
    });
    return () => {
      clear();
      off();
    };
  }, []);

  const status =
    !isPlaying || countingIn
      ? `Starts here · ${barsText(step.bars)}`
      : `Bar ${at.barInStep + 1} of ${step.bars}`;
  const nextText = !next
    ? 'Last step'
    : next.sticking !== step.sticking
      ? `Next: ${next.sticking}`
      : `Next: ${LADDER_RUNG_LABELS[next.rung].toLowerCase()}s`;

  let index = 0;
  return (
    <Card surface="card" className="flex w-full flex-col gap-4 p-4">
      <div className="flex items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="truncate text-lg font-semibold text-fg">
            {LADDER_RUNG_LABELS[step.rung]}s
          </p>
          <p className="text-xs tabular-nums text-fg-tertiary">
            <span className="capitalize">{step.sticking}</span> · {status}
          </p>
          <p className="text-xs text-fg-secondary">{nextText}</p>
        </div>
        <div className="flex h-10 items-end gap-1" aria-hidden>
          {climb.map((s) => (
            <span
              key={s.i}
              data-ladder-step={s.i === at.stepIndex ? 'current' : undefined}
              className={cn(
                'w-2 rounded-[2px] transition-colors sm:w-3',
                s.i === at.stepIndex
                  ? 'bg-accent-gradient'
                  : s.i < at.stepIndex
                    ? 'bg-fg/35'
                    : 'bg-fg/12',
              )}
              style={{
                height: `${((LADDER_RUNGS.indexOf(s.rung) + 1) / LADDER_RUNGS.length) * 100}%`,
              }}
            />
          ))}
        </div>
      </div>

      <div
        ref={notesRef}
        className={cn(
          'paper min-h-[5.5rem] flex-wrap content-center items-center justify-center gap-x-3 gap-y-2 rounded-[8px] px-2 py-3 sm:flex sm:min-h-0',
          // Four long groups don't fit across a phone: two rows of two.
          groups.length === 4 && groups[0].length > 2
            ? 'grid grid-cols-[auto_auto]'
            : 'flex',
        )}
        role="img"
        aria-label={`Sticking: ${groups
          .map((g) =>
            g.map((n) => (n.accent ? `${n.hand} accent` : n.hand)).join(' '),
          )
          .join(', ')}`}
      >
        {groups.map((group, g) => (
          <span key={g} className="flex">
            {group.map((n) => {
              const i = index++;
              return (
                <span
                  key={i}
                  data-note={i}
                  data-hand={n.hand}
                  className="ladder-note"
                >
                  <span className="ladder-accent">{n.accent ? '>' : ''}</span>
                  {n.hand}
                </span>
              );
            })}
          </span>
        ))}
      </div>
    </Card>
  );
}
