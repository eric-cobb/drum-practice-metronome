import { describe, expect, it } from 'vitest';
import { DEFAULT_LADDER, parseLadder } from '../state/ladderConfig';
import type { LadderConfig, TimeSignature } from '../types';
import {
  ladderAt,
  ladderBar,
  ladderClick,
  ladderNotesPerBar,
  ladderPlan,
  ladderTicksPerPulse,
  type LadderPlan,
} from './ladder';
import { advancePosition, INITIAL_POSITION } from './position';

const FOUR: TimeSignature = { numerator: 4, denominator: 4 };
const plan = (extra: Partial<LadderConfig> = {}, ts = FOUR): LadderPlan => {
  const p = ladderPlan({ ...DEFAULT_LADDER, ...extra }, ts);
  if (!p) throw new Error('no plan');
  return p;
};
const BEATS = [true, false, false, false];

/** Walk whole bars the way the scheduler does. `time` is the running total, in
 *  beats; `beat` is where a click falls in its bar. */
function play(p: LadderPlan, bars: number, beatAccents = BEATS) {
  const out: { bar: number; beat: number; click: string }[] = [];
  let pos = INITIAL_POSITION;
  let time = 0;
  while (pos.barCount < bars) {
    const at = ladderAt(p, pos.barCount);
    const ticks = ladderTicksPerPulse(at.step.rung);
    const click = ladderClick(
      p,
      at,
      pos.pulseInBar,
      pos.subTickInPulse,
      beatAccents,
    );
    if (click) {
      out.push({
        bar: pos.barCount,
        beat:
          Math.round((pos.pulseInBar + pos.subTickInPulse / ticks) * 1000) /
          1000,
        click,
      });
    }
    time += 1 / ticks;
    pos = advancePosition(pos, ticks, p.pulsesPerBar);
  }
  return { out, time };
}

describe('ladder plan', () => {
  it('climbs through every subdivision and comes back down', () => {
    expect(plan().steps.map((s) => s.rung)).toEqual([
      'quarter',
      'quarterTriplet',
      'eighth',
      'eighthTriplet',
      'sixteenth',
      'sixteenthTriplet',
      'sixteenth',
      'eighthTriplet',
      'eighth',
      'quarterTriplet',
      'quarter',
    ]);
    expect(plan().totalBars).toBe(44);
    expect(plan({ down: false }).steps).toHaveLength(6);
    expect(plan({ rungs: ['sixteenth'] }).steps).toHaveLength(1);
  });

  it('plays the whole ladder once per sticking', () => {
    const p = plan({ stickings: ['singles', 'doubles', 'paradiddles'] });
    expect(p.steps).toHaveLength(33);
    expect(ladderAt(p, 44).step).toMatchObject({
      rung: 'quarter',
      sticking: 'doubles',
    });
  });

  it('gives each note position its own bars when the accent moves', () => {
    const p = plan({ accent: 'move', bars: 2, down: false });
    expect(p.steps.map((s) => s.bars)).toEqual([2, 6, 4, 6, 8, 12]);
  });

  it('drops quarter triplets in odd meters, and needs a quarter-note beat', () => {
    expect(plan({}, { numerator: 3, denominator: 4 }).steps).toHaveLength(9);
    expect(
      ladderPlan(DEFAULT_LADDER, { numerator: 6, denominator: 8 }),
    ).toBeNull();
  });

  it('keeps counting steps when the ladder repeats', () => {
    expect(ladderAt(plan(), 44)).toMatchObject({
      stepIndex: 0,
      stepNumber: 12,
      barInStep: 0,
    });
  });
});

describe('ladder clicks', () => {
  it('spreads quarter triplets evenly over two beats, with the beat between', () => {
    const { out } = play(plan({ rungs: ['quarterTriplet'], bars: 1 }), 1);
    expect(out).toEqual([
      { bar: 0, beat: 0, click: 'accent' },
      { bar: 0, beat: 0.667, click: 'sub' },
      { bar: 0, beat: 1, click: 'beat' },
      { bar: 0, beat: 1.333, click: 'sub' },
      { bar: 0, beat: 2, click: 'beat' },
      { bar: 0, beat: 2.667, click: 'sub' },
      { bar: 0, beat: 3, click: 'beat' },
      { bar: 0, beat: 3.333, click: 'sub' },
    ]);
  });

  it('never loses the beat: every bar of every step is four beats long', () => {
    const p = plan({ bars: 1 });
    const { out, time } = play(p, p.totalBars);
    expect(time).toBeCloseTo(p.totalBars * 4, 3);
    for (let bar = 0; bar < p.totalBars; bar++) {
      const beats = out.filter((c) => c.bar === bar).map((c) => c.beat);
      expect(beats).toEqual(expect.arrayContaining([0, 1, 2, 3]));
    }
  });

  it('moves the accent one note later each time', () => {
    const { out } = play(
      plan({ rungs: ['sixteenth'], accent: 'move', bars: 1 }),
      4,
    );
    const accents = [0, 1, 2, 3].map((bar) =>
      out
        .filter((c) => c.bar === bar && c.click === 'accent')
        .map((c) => c.beat % 1),
    );
    expect(accents).toEqual([0, 0.25, 0.5, 0.75].map((x) => [x, x, x, x]));
  });

  it('uses the accents chosen for each subdivision', () => {
    const p = plan({
      rungs: ['eighth', 'eighthTriplet'],
      accent: 'custom',
      bars: 1,
      down: false,
      custom: { eighth: [false, true], eighthTriplet: [true, false, true] },
    });
    const { out } = play(p, 2);
    const on = (bar: number) =>
      out
        .filter((c) => c.bar === bar && c.click === 'accent' && c.beat < 1)
        .map((c) => c.beat);
    expect(on(0)).toEqual([0.5]);
    expect(on(1)).toEqual([0, 0.667]);
  });
});

describe('ladder notation', () => {
  const hands = (p: LadderPlan, bar: number) =>
    ladderBar(p, ladderAt(p, bar), BEATS).map((g) =>
      g.map((n) => n.hand).join(''),
    );

  it('groups notes by beat, and quarter triplets by two beats', () => {
    expect(hands(plan({ rungs: ['quarterTriplet'] }), 0)).toEqual([
      'RLR',
      'LRL',
    ]);
    expect(
      hands(plan({ rungs: ['sixteenth'], stickings: ['paradiddles'] }), 0),
    ).toEqual(['RLRR', 'LRLL', 'RLRR', 'LRLL']);
    expect(ladderNotesPerBar('sixteenthTriplet', 4)).toBe(24);
  });

  it('carries the sticking across the bar line', () => {
    const p = plan({ rungs: ['eighthTriplet'], stickings: ['paradiddles'] });
    // 12 notes a bar against an 8-note sticking: bar 2 starts halfway through.
    expect(hands(p, 0).join('')).toBe('RLRRLRLLRLRR');
    expect(hands(p, 1).join('')).toBe('LRLLRLRRLRLL');
  });
});

describe('parseLadder', () => {
  it('falls back to defaults for missing, corrupt or empty settings', () => {
    expect(parseLadder(null)).toEqual(DEFAULT_LADDER);
    expect(parseLadder('nope')).toEqual(DEFAULT_LADDER);
    expect(parseLadder('{"rungs":[],"bars":999,"accent":"x"}')).toEqual({
      ...DEFAULT_LADDER,
      bars: 32,
    });
  });

  it('round-trips valid settings', () => {
    const c: LadderConfig = {
      rungs: ['eighth', 'sixteenth'],
      bars: 8,
      down: false,
      stickings: ['doubles'],
      accent: 'custom',
      custom: { eighth: [false, true] },
    };
    expect(parseLadder(JSON.stringify(c))).toEqual(c);
  });
});
