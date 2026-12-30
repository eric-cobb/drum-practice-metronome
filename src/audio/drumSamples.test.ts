import { describe, expect, it } from 'vitest';
import type { Voice } from '../types';
import { pickLayer, sampleKey, sampleSpec, sampleUrls } from './drumSamples';

const VOICES: Voice[] = [
  'snare',
  'kick',
  'hihat-closed',
  'hihat-open',
  'hihat-foot',
  'ride',
  'ride-bell',
  'crash',
  'tom-high',
  'tom-mid',
  'tom-low',
];

describe('drum samples', () => {
  it('has at least two recordings for every voice and hand', () => {
    for (const voice of VOICES) {
      for (const hand of ['R', 'L'] as const) {
        const { file } = sampleSpec(sampleKey(voice, hand));
        expect(sampleUrls(file).length, file).toBeGreaterThan(1);
      }
    }
  });

  it('does not mix up voices whose names share a prefix', () => {
    expect(sampleUrls('ride').some((u) => u.includes('bell'))).toBe(false);
  });

  it('uses harder recordings for louder strokes', () => {
    expect(pickLayer(12, 1, 0)).toBe(11);
    expect(pickLayer(12, 0.5, 0)).toBeLessThan(7);
    expect(pickLayer(12, 0.05, 0)).toBeLessThan(2);
  });

  it('never repeats a recording back to back, and stays in range', () => {
    for (const v of [0, 0.2, 0.5, 1]) {
      for (const n of [2, 3, 12]) {
        const [a, b] = [pickLayer(n, v, 0), pickLayer(n, v, 1)];
        expect(a).not.toBe(b);
        expect(Math.min(a, b)).toBeGreaterThanOrEqual(0);
        expect(Math.max(a, b)).toBeLessThan(n);
      }
    }
  });
});
