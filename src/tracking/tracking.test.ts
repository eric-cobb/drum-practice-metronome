import { describe, expect, it } from 'vitest';
import { Matcher, verdictFor } from './matcher';
import { positionLabel, summarize } from './summary';
import { expectedFromEvent } from './tracker';
import type { GridSlot } from './types';
import type { PatternEvent, Voice } from '../types';

/** Slots for `bars` bars of a pattern at `bpm` (or grid mode when pattern is
 *  null), 2 subdivisions per beat in 4/4. */
function slots(bpm: number, bars: number, pattern: PatternEvent[] | null, subs = 2): GridSlot[] {
  const interval = 60 / bpm / subs;
  const perBar = 4 * subs;
  const out: GridSlot[] = [];
  for (let b = 0; b < bars; b++) {
    for (let n = 0; n < perBar; n++) {
      out.push({
        time: 1 + (b * perBar + n) * interval,
        barIndex: 0,
        noteIndex: n,
        barCount: b,
        subInPulse: n % subs,
        subsPerPulse: subs,
        interval,
        expected: pattern ? expectedFromEvent(pattern[n]) : null,
      });
    }
  }
  return out;
}

const snare = (extra: Partial<Extract<PatternEvent, object>> = {}): PatternEvent => ({
  voices: ['snare'],
  sticking: 'R',
  ...extra,
});
const hit = (time: number, voice: Voice = 'snare', velocity = 80) => ({ time, voice, velocity, note: 38 });

function load(m: Matcher, ss: GridSlot[]) {
  ss.forEach((s) => m.addSlot(s));
}

describe('verdictFor', () => {
  it('buckets by absolute offset', () => {
    expect(verdictFor(-9)).toBe('tight');
    expect(verdictFor(20)).toBe('good');
    expect(verdictFor(-40)).toBe('off');
  });
});

describe('Matcher — pattern mode', () => {
  const eighths: PatternEvent[] = Array.from({ length: 8 }, () => snare());

  it('matches hits to their slots with signed offsets', () => {
    const m = new Matcher('pattern');
    const ss = slots(120, 1, eighths);
    load(m, ss);
    const r1 = m.addHit(hit(ss[0].time + 0.008));
    const r2 = m.addHit(hit(ss[1].time - 0.02));
    expect(r1?.verdict).toBe('tight');
    expect(r1?.offsetMs).toBeCloseTo(8, 5);
    expect(r2?.verdict).toBe('good');
    expect(r2?.offsetMs).toBeCloseTo(-20, 5);
  });

  it('flags duplicates as extra and wrong pads as wrong', () => {
    const m = new Matcher('pattern');
    const ss = slots(120, 1, eighths);
    load(m, ss);
    m.addHit(hit(ss[0].time));
    expect(m.addHit(hit(ss[0].time + 0.01))?.verdict).toBe('extra');
    expect(m.addHit(hit(ss[1].time, 'tom-high'))?.verdict).toBe('wrong');
  });

  it('counts a hit on a rest as extra', () => {
    const m = new Matcher('pattern');
    const ss = slots(120, 1, [snare(), 'rest', snare(), 'rest', snare(), 'rest', snare(), 'rest']);
    load(m, ss);
    expect(m.addHit(hit(ss[1].time))?.verdict).toBe('extra');
  });

  it('ignores count-in hits before the first slot', () => {
    const m = new Matcher('pattern');
    load(m, slots(120, 1, eighths));
    expect(m.addHit(hit(0.5))).toBeNull();
  });

  it('reports misses only after a slot window closes', () => {
    const m = new Matcher('pattern');
    const ss = slots(120, 1, eighths);
    load(m, ss);
    m.addHit(hit(ss[0].time));
    expect(m.sweep(ss[1].time)).toHaveLength(0); // slot 1 still open
    const missed = m.sweep(ss[3].time);
    expect(missed.map((x) => x.noteIndex)).toEqual([1, 2]);
  });

  it('treats hi-hat open/closed as the same drum', () => {
    const m = new Matcher('pattern');
    const ss = slots(120, 1, Array.from({ length: 8 }, () => ({ voices: ['hihat-closed'] as Voice[] })));
    load(m, ss);
    expect(m.addHit(hit(ss[0].time, 'hihat-open'))?.verdict).toBe('tight');
  });

  it('matches several drums on one slot (kick + hi-hat)', () => {
    const m = new Matcher('pattern');
    const ss = slots(120, 1, Array.from({ length: 8 }, () => ({ voices: ['hihat-closed', 'kick'] as Voice[] })));
    load(m, ss);
    expect(m.addHit(hit(ss[0].time, 'kick'))?.verdict).toBe('tight');
    expect(m.addHit(hit(ss[0].time + 0.005, 'hihat-closed'))?.verdict).toBe('tight');
    m.sweep(Infinity);
    expect(m.misses.filter((x) => x.slot === 0)).toHaveLength(0);
  });

  it('scores the main note of a flam and labels the grace note', () => {
    const m = new Matcher('pattern');
    const ss = slots(100, 1, Array.from({ length: 8 }, () => snare({ ornament: 'flam' })));
    load(m, ss);
    const grace = m.addHit(hit(ss[0].time - 0.03));
    const main = m.addHit(hit(ss[0].time + 0.002));
    expect(main?.verdict).toBe('tight');
    expect(grace?.verdict).toBe('grace'); // re-labelled in place
  });

  it('drops unplayed slots after a stop', () => {
    const m = new Matcher('pattern');
    const ss = slots(120, 1, eighths);
    load(m, ss);
    m.addHit(hit(ss[0].time));
    m.truncateAfter(ss[2].time);
    m.sweep(Infinity);
    expect(m.expectedCount()).toBe(3);
    expect(m.misses).toHaveLength(2);
  });
});

describe('Matcher — grid mode', () => {
  it('accepts any drum, once per drum per slot', () => {
    const m = new Matcher('grid');
    const ss = slots(100, 1, null);
    load(m, ss);
    expect(m.addHit(hit(ss[2].time, 'kick'))?.verdict).toBe('tight');
    expect(m.addHit(hit(ss[2].time, 'crash'))?.verdict).toBe('tight');
    expect(m.addHit(hit(ss[2].time + 0.004, 'kick'))?.verdict).toBe('extra');
    m.sweep(Infinity);
    expect(m.misses).toHaveLength(0);
  });

  it('caps the window so very late hits are extra at slow tempos', () => {
    const m = new Matcher('grid');
    const ss = slots(40, 1, null, 1); // 1.5 s apart
    load(m, ss);
    expect(m.addHit(hit(ss[0].time + 0.3))?.verdict).toBe('extra');
  });
});

describe('summarize', () => {
  it('returns null for too little playing', () => {
    const m = new Matcher('grid');
    const ss = slots(100, 1, null);
    load(m, ss);
    m.addHit(hit(ss[0].time));
    m.sweep(Infinity);
    expect(summarize(m, 0)).toBeNull();
  });

  it('computes push/drag, consistency, pocket and per-position stats', () => {
    const m = new Matcher('pattern');
    const pattern: PatternEvent[] = Array.from({ length: 8 }, (_, i) => snare({ accent: i === 0 }));
    const ss = slots(120, 4, pattern);
    load(m, ss);
    ss.forEach((s, i) => {
      // Downbeats ("1") on time; the "&" dragged by 20 ms. Accents louder.
      const late = s.subInPulse === 1 ? 0.02 : 0;
      if (i === 5) return; // one miss
      m.addHit(hit(s.time + late, 'snare', s.noteIndex === 0 ? 120 : 70));
    });
    m.sweep(Infinity);
    const sum = summarize(m, 12);
    expect(sum).not.toBeNull();
    if (!sum) return;
    expect(sum.mode).toBe('pattern');
    expect(sum.latencyMs).toBe(12);
    expect(sum.expected).toBe(32);
    expect(sum.misses).toBe(1);
    expect(sum.hits).toBe(31);
    expect(sum.accuracyPct).toBe(97);
    expect(sum.meanOffsetMs).toBeGreaterThan(8);
    const and = sum.byPosition.find((p) => p.label === '&');
    const one = sum.byPosition.find((p) => p.label === '1');
    expect(and?.meanOffsetMs).toBeCloseTo(20, 0);
    expect(one?.meanOffsetMs).toBeCloseTo(0, 0);
    expect(sum.velocity?.accentRatio).toBeCloseTo(120 / 70, 1);
    expect(sum.velocity?.cv).toBe(0);
    expect(sum.bars).toHaveLength(4);
    expect(sum.byVoice.snare.n).toBe(31);
  });

  it('measures drift over a session', () => {
    const m = new Matcher('grid');
    const ss = slots(120, 32, null); // 64 s
    load(m, ss);
    ss.forEach((s) => m.addHit(hit(s.time + ((s.time - 1) / 60) * 0.03))); // +30 ms/min, ≤ window
    m.sweep(Infinity);
    const sum = summarize(m, 0);
    expect(sum?.driftMsPerMin).toBeCloseTo(30, 0);
  });
});

describe('positionLabel', () => {
  it('names 16th and triplet positions', () => {
    expect([0, 1, 2, 3].map((i) => positionLabel(i, 4))).toEqual(['1', 'e', '&', 'a']);
    expect(positionLabel(1, 3)).toBe('trip');
  });
});
