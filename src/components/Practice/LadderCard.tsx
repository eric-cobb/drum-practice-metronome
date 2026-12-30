import type { ReactNode } from 'react';
import {
  ladderFits,
  ladderSeconds,
  NOTES_PER_GROUP,
  rungFits,
} from '../../audio/ladder';
import {
  clampLadderBars,
  LADDER_BARS_MAX,
  LADDER_BARS_MIN,
  saveLadder,
} from '../../state/ladderConfig';
import { useMetronomeStore } from '../../state/metronome';
import {
  LADDER_RUNGS,
  LADDER_RUNG_LABELS,
  LADDER_STICKINGS,
  type LadderConfig,
} from '../../types';
import { Card, Stepper, Toggle, cn } from '../ui';
import { useLadderPlan } from './useLadderPlan';

const ACCENT_MODES: {
  value: LadderConfig['accent'];
  label: string;
  hint: string;
}[] = [
  {
    value: 'beat',
    label: 'Beats',
    hint: 'Uses the beats chosen under Accents.',
  },
  {
    value: 'move',
    label: 'Moving',
    hint: 'The accent starts on the first note of each group and shifts one note later every few bars, until it has landed on all of them.',
  },
  {
    value: 'custom',
    label: 'Custom',
    hint: 'Pick the accented notes for each subdivision.',
  },
];

function Choice({
  selected,
  onClick,
  children,
  ...rest
}: {
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
  title?: string;
  'aria-label'?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        'h-9 min-w-9 rounded-[8px] px-3 text-sm font-medium tabular-nums transition focus:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40',
        selected
          ? 'bg-accent-gradient-strong text-white'
          : 'surface-deep text-fg-secondary hover:brightness-110',
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-xs font-medium text-fg-tertiary">
        {label}
      </legend>
      {children}
    </fieldset>
  );
}

/** Add or remove an item, keeping the list in `all`'s order and never empty. */
function toggled<T>(all: readonly T[], list: T[], item: T): T[] {
  const next = all.filter((x) =>
    x === item ? !list.includes(x) : list.includes(x),
  );
  return next.length > 0 ? next : list;
}

function formatMinutes(seconds: number): string {
  if (seconds < 90) return `${Math.round(seconds)} sec`;
  const min = Math.round(seconds / 60);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

/** Subdivision-ladder settings (SPEC §6a). Locked while playing, like the
 *  config pills above it. */
export function LadderCard() {
  const ladder = useMetronomeStore((s) => s.ladder);
  const setLadder = useMetronomeStore((s) => s.setLadder);
  const timeSignature = useMetronomeStore((s) => s.timeSignature);
  const isPlaying = useMetronomeStore((s) => s.isPlaying);
  const bpm = useMetronomeStore((s) => s.bpm);
  const plan = useLadderPlan();
  if (!ladder) return null;

  const update = (change: Partial<LadderConfig>) => {
    const next = { ...ladder, ...change };
    saveLadder(next);
    setLadder(next);
  };

  if (!ladderFits(timeSignature)) {
    return (
      <Card surface="card" className="w-full p-4 text-sm text-fg-secondary">
        The ladder needs a quarter-note beat. Pick a time signature like 4/4 to
        use it.
      </Card>
    );
  }

  const mode = ACCENT_MODES.find((m) => m.value === ladder.accent)!;
  // Quarters have one note per beat, so there's nothing to place.
  const customRungs = LADDER_RUNGS.filter(
    (r) =>
      ladder.rungs.includes(r) && rungFits(r, timeSignature) && r !== 'quarter',
  );

  return (
    <Card
      surface="card"
      inert={isPlaying}
      className={cn(
        'flex w-full flex-col gap-5 p-4 transition-opacity duration-200',
        isPlaying && 'opacity-40',
      )}
    >
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-sm font-semibold text-fg">Subdivision ladder</h2>
        <span className="text-xs tabular-nums text-fg-tertiary">
          {plan
            ? `${plan.steps.length} step${plan.steps.length === 1 ? '' : 's'} · about ${formatMinutes(ladderSeconds(plan, bpm))} at ${bpm} bpm`
            : 'No steps fit this time signature'}
        </span>
      </div>

      <Field label="Steps">
        <div className="flex flex-wrap gap-2">
          {LADDER_RUNGS.map((r) => {
            const fits = rungFits(r, timeSignature);
            return (
              <Choice
                key={r}
                selected={fits && ladder.rungs.includes(r)}
                disabled={!fits}
                title={
                  fits ? undefined : 'Needs an even number of beats per bar'
                }
                onClick={() =>
                  update({ rungs: toggled(LADDER_RUNGS, ladder.rungs, r) })
                }
              >
                {LADDER_RUNG_LABELS[r]}
              </Choice>
            );
          })}
        </div>
        <Toggle
          label="Come back down"
          checked={ladder.down}
          onChange={(down) => update({ down })}
        />
      </Field>

      <Field label="Sticking">
        <div className="flex flex-wrap gap-2">
          {LADDER_STICKINGS.map((s) => (
            <Choice
              key={s}
              selected={ladder.stickings.includes(s)}
              onClick={() =>
                update({
                  stickings: toggled(LADDER_STICKINGS, ladder.stickings, s),
                })
              }
            >
              <span className="capitalize">{s}</span>
            </Choice>
          ))}
        </div>
        {ladder.stickings.length > 1 && (
          <p className="text-xs text-fg-tertiary">
            Plays the whole ladder with each one in turn.
          </p>
        )}
      </Field>

      <Field label="Accents">
        <div className="flex flex-wrap gap-2">
          {ACCENT_MODES.map((m) => (
            <Choice
              key={m.value}
              selected={ladder.accent === m.value}
              onClick={() => update({ accent: m.value })}
            >
              {m.label}
            </Choice>
          ))}
        </div>
        <p className="text-xs text-fg-tertiary">{mode.hint}</p>
        {ladder.accent === 'custom' &&
          customRungs.map((r) => {
            const n = NOTES_PER_GROUP[r];
            const row = Array.from(
              { length: n },
              (_, i) => ladder.custom[r]?.[i] ?? i === 0,
            );
            return (
              <div
                key={r}
                className="flex flex-wrap items-center justify-between gap-2"
              >
                <span className="text-sm text-fg">{LADDER_RUNG_LABELS[r]}</span>
                <div className="flex gap-1.5">
                  {row.map((on, i) => (
                    <Choice
                      key={i}
                      selected={on}
                      aria-label={`${LADDER_RUNG_LABELS[r]}, note ${i + 1} accent`}
                      onClick={() =>
                        update({
                          custom: {
                            ...ladder.custom,
                            [r]: row.map((x, j) => (j === i ? !x : x)),
                          },
                        })
                      }
                    >
                      {i + 1}
                    </Choice>
                  ))}
                </div>
              </div>
            );
          })}
      </Field>

      <Stepper
        label={
          ladder.accent === 'move'
            ? 'Bars per accent position'
            : 'Bars per step'
        }
        value={ladder.bars}
        min={LADDER_BARS_MIN}
        max={LADDER_BARS_MAX}
        onChange={(v) => update({ bars: clampLadderBars(v) })}
      />
    </Card>
  );
}
