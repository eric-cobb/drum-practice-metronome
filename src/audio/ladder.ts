// Subdivision ladder (SPEC §6a): the tempo stays put while the note rate climbs
// from quarters to 16th triplets and back down. Pure, like position.ts: this
// turns the settings into a list of steps and answers "what sounds on this
// tick?"; the scheduler does the timing.

import { getBeatGrouping, subdivisionsPerPulse } from '../meter';
import {
  LADDER_RUNGS,
  type LadderConfig,
  type LadderRung,
  type LadderSticking,
  type Sticking,
  type TimeSignature,
} from '../types';
import type { ClickType } from './sounds';

/** Notes in one repeating group: a beat, or two beats for quarter triplets. */
export const NOTES_PER_GROUP: Record<LadderRung, number> = {
  quarter: 1,
  quarterTriplet: 3,
  eighth: 2,
  eighthTriplet: 3,
  sixteenth: 4,
  sixteenthTriplet: 6,
};

const STICKING_HANDS: Record<LadderSticking, string> = {
  singles: 'RL',
  doubles: 'RRLL',
  paradiddles: 'RLRRLRLL',
};

export interface LadderStep {
  rung: LadderRung;
  sticking: LadderSticking;
  startBar: number;
  bars: number;
}

export interface LadderPlan {
  config: LadderConfig;
  pulsesPerBar: number;
  steps: LadderStep[];
  totalBars: number;
}

/** The ladder needs a quarter-note beat; elsewhere "8th triplet" and friends
 *  either don't exist or collapse into each other (meter.ts). */
export function ladderFits(ts: TimeSignature): boolean {
  return ts.denominator === 4;
}

/** Quarter triplets span two beats, so they need an even number per bar. */
export function rungFits(rung: LadderRung, ts: TimeSignature): boolean {
  return (
    ladderFits(ts) && (rung !== 'quarterTriplet' || ts.numerator % 2 === 0)
  );
}

function build(config: LadderConfig, ts: TimeSignature): LadderPlan | null {
  const up = LADDER_RUNGS.filter(
    (r) => config.rungs.includes(r) && rungFits(r, ts),
  );
  if (up.length === 0 || config.stickings.length === 0) return null;
  const order = config.down ? [...up, ...up.slice(0, -1).reverse()] : up;

  const steps: LadderStep[] = [];
  let startBar = 0;
  for (const sticking of config.stickings) {
    for (const rung of order) {
      // A moving accent gives every note position its own `bars` bars.
      const bars =
        config.bars * (config.accent === 'move' ? NOTES_PER_GROUP[rung] : 1);
      steps.push({ rung, sticking, startBar, bars });
      startBar += bars;
    }
  }
  return {
    config,
    pulsesPerBar: getBeatGrouping(ts).pulsesPerBar,
    steps,
    totalBars: startBar,
  };
}

let last: {
  config: LadderConfig;
  ts: TimeSignature;
  plan: LadderPlan | null;
} | null = null;

/** The plan for the current settings, or null when there's no ladder to play.
 *  Remembers the last answer: the scheduler asks on every tick, and React needs
 *  a stable reference. */
export function ladderPlan(
  config: LadderConfig | null,
  ts: TimeSignature,
): LadderPlan | null {
  if (!config) return null;
  if (last?.config !== config || last.ts !== ts) {
    last = { config, ts, plan: build(config, ts) };
  }
  return last.plan;
}

export interface LadderPosition {
  step: LadderStep;
  stepIndex: number;
  barInStep: number;
  /** 1-based count of steps played, still counting when the ladder repeats. */
  stepNumber: number;
}

export function ladderAt(plan: LadderPlan, barCount: number): LadderPosition {
  const pass = Math.floor(barCount / plan.totalBars);
  const bar = barCount % plan.totalBars;
  let i = plan.steps.length - 1;
  while (plan.steps[i].startBar > bar) i--;
  return {
    step: plan.steps[i],
    stepIndex: i,
    barInStep: bar - plan.steps[i].startBar,
    stepNumber: pass * plan.steps.length + i + 1,
  };
}

/** Scheduler ticks per beat. Quarter triplets run on the 8th-triplet grid and
 *  sound every other tick, so the beat in between stays on the grid too. */
export function ladderTicksPerPulse(rung: LadderRung): number {
  return rung === 'quarterTriplet' ? 3 : subdivisionsPerPulse(rung, false, 4);
}

export function ladderNotesPerBar(
  rung: LadderRung,
  pulsesPerBar: number,
): number {
  return (
    (pulsesPerBar / (rung === 'quarterTriplet' ? 2 : 1)) * NOTES_PER_GROUP[rung]
  );
}

/** The note on a tick, or null when none falls there. */
export function ladderNoteAt(
  rung: LadderRung,
  pulseInBar: number,
  subTick: number,
): { noteIndex: number; inGroup: number } | null {
  if (rung !== 'quarterTriplet') {
    const n = NOTES_PER_GROUP[rung];
    return { noteIndex: pulseInBar * n + subTick, inGroup: subTick };
  }
  const tick = (pulseInBar % 2) * 3 + subTick;
  if (tick % 2 !== 0) return null;
  return {
    noteIndex: Math.floor(pulseInBar / 2) * 3 + tick / 2,
    inGroup: tick / 2,
  };
}

/** Whether a note is accented. `beatAccents` is the per-beat pattern from the
 *  Accents card; quarters always use it, having no notes between the beats. */
export function ladderAccent(
  config: LadderConfig,
  rung: LadderRung,
  barInStep: number,
  noteIndex: number,
  beatAccents: boolean[],
): boolean {
  const n = NOTES_PER_GROUP[rung];
  const inGroup = noteIndex % n;
  if (config.accent === 'beat' || rung === 'quarter') {
    const beat =
      Math.floor(noteIndex / n) * (rung === 'quarterTriplet' ? 2 : 1);
    return inGroup === 0 && (beatAccents[beat] ?? beat === 0);
  }
  if (config.accent === 'move') {
    return inGroup === Math.floor(barInStep / config.bars) % n;
  }
  return config.custom[rung]?.[inGroup] ?? inGroup === 0;
}

/** What to click on a tick, or null for silence. The beat always sounds, so an
 *  accent off the beat is heard against it. */
export function ladderClick(
  plan: LadderPlan,
  at: LadderPosition,
  pulseInBar: number,
  subTick: number,
  beatAccents: boolean[],
): ClickType | null {
  const { rung } = at.step;
  const note = ladderNoteAt(rung, pulseInBar, subTick);
  if (
    note &&
    ladderAccent(plan.config, rung, at.barInStep, note.noteIndex, beatAccents)
  ) {
    return 'accent';
  }
  if (subTick === 0) return 'beat';
  return note ? 'sub' : null;
}

export interface LadderNote {
  hand: Sticking;
  accent: boolean;
}

/** One bar of a step as written notes, grouped by beat for display. The
 *  sticking runs on across the bar line and starts over with each step. */
export function ladderBar(
  plan: LadderPlan,
  at: LadderPosition,
  beatAccents: boolean[],
): LadderNote[][] {
  const { rung, sticking } = at.step;
  const perBar = ladderNotesPerBar(rung, plan.pulsesPerBar);
  const hands = STICKING_HANDS[sticking];
  const groups: LadderNote[][] = [];
  for (let i = 0; i < perBar; i++) {
    if (i % NOTES_PER_GROUP[rung] === 0) groups.push([]);
    groups[groups.length - 1].push({
      hand: hands[(at.barInStep * perBar + i) % hands.length] as Sticking,
      accent: ladderAccent(plan.config, rung, at.barInStep, i, beatAccents),
    });
  }
  return groups;
}

export function ladderSeconds(plan: LadderPlan, bpm: number): number {
  return (plan.totalBars * plan.pulsesPerBar * 60) / bpm;
}
