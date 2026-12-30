import { describe, expect, it } from 'vitest';
import type { Exercise, Hit, PatternEvent } from '../types';
import { buildPreviewPlan, previewReps, VELOCITY } from './previewPattern';

const hit = (extra: Partial<Hit> = {}): Hit => ({
  voices: ['snare'],
  sticking: 'R',
  ...extra,
});
const ex = (
  bar: PatternEvent[],
  extra: Partial<Exercise> = {},
): Pick<Exercise, 'pattern' | 'timeSignature' | 'subdivision'> => ({
  pattern: [bar],
  timeSignature: { numerator: 2, denominator: 4 },
  subdivision: 'eighth',
  ...extra,
});

describe('buildPreviewPlan', () => {
  it('spaces strokes on the subdivision grid and skips rests', () => {
    const plan = buildPreviewPlan(ex([hit(), 'rest', hit(), hit()]), 60);
    expect(plan.strokes.map((s) => s.time)).toEqual([0, 1, 1.5]);
    expect(plan.notes).toHaveLength(4);
    expect(plan.beats.map((b) => b.time)).toEqual([0, 1]);
    expect(plan.duration).toBe(2);
  });

  it('plays a six-stroke roll as six even notes per beat, accents outside', () => {
    const beat = [
      hit({ accent: true }),
      hit(),
      hit(),
      hit(),
      hit(),
      hit({ accent: true }),
    ];
    const plan = buildPreviewPlan(
      ex([...beat, ...beat], { subdivision: 'sixteenthTriplet' }),
      60,
    );
    expect(plan.strokes[1].time).toBeCloseTo(1 / 6);
    expect(plan.strokes[6].time).toBeCloseTo(1);
    expect(plan.strokes.map((s) => s.velocity === VELOCITY.accent)).toEqual(
      [...beat, ...beat].map((h) => h.accent === true),
    );
  });

  it('counts compound meter in dotted quarters', () => {
    const plan = buildPreviewPlan(
      ex(
        Array.from({ length: 6 }, () => hit()),
        {
          timeSignature: { numerator: 6, denominator: 8 },
        },
      ),
      60,
    );
    expect(plan.duration).toBe(2);
    expect(plan.strokes[3].time).toBeCloseTo(1);
  });

  it('puts one soft grace note before a flam and two before a drag, other hand', () => {
    const graces = (ornament: 'flam' | 'drag') =>
      buildPreviewPlan(
        ex([hit({ ornament }), 'rest', 'rest', 'rest']),
        60,
      ).strokes.filter((s) => s.time < 0);
    expect(graces('flam')).toHaveLength(1);
    expect(graces('drag')).toHaveLength(2);
    expect(
      graces('drag').every(
        (s) => s.hand === 'L' && s.velocity < VELOCITY.normal,
      ),
    ).toBe(true);
  });

  it('keeps ornaments inside their own step at fast tempos', () => {
    const plan = buildPreviewPlan(
      ex(
        Array.from({ length: 8 }, () => hit({ ornament: 'drag' })),
        {
          subdivision: 'sixteenth',
        },
      ),
      300,
    );
    const times = plan.strokes.map((s) => s.time);
    expect(new Set(times).size).toBe(24);
    // Two graces then their note, every time: nothing overtakes a neighbour.
    plan.strokes.forEach((s, i) =>
      expect(s.velocity).toBe(i % 3 === 2 ? VELOCITY.normal : VELOCITY.grace),
    );
  });

  it('chokes an open hi-hat at the next hi-hat stroke, across the bar line', () => {
    const plan = buildPreviewPlan(
      ex([
        hit({ voices: ['hihat-closed'] }),
        hit(),
        hit(),
        hit({ voices: ['hihat-open'] }),
      ]),
      60,
      2,
    );
    const opens = plan.strokes.filter((s) => s.voice === 'hihat-open');
    expect(opens.map((s) => s.chokeAt)).toEqual([2, undefined]);
  });
});

describe('previewReps', () => {
  it('fills about five seconds, playing long exercises once', () => {
    expect(previewReps(10)).toBe(1);
    expect(previewReps(1.5)).toBe(4);
    expect(previewReps(0.2)).toBe(8);
  });
});
