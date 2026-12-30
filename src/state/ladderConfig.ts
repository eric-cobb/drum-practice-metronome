// The last-used subdivision-ladder settings (SPEC §6a), kept in localStorage so
// turning the ladder back on brings back the same setup.

import { readLocal, writeLocal } from '../storage';
import {
  LADDER_RUNGS,
  LADDER_STICKINGS,
  type LadderConfig,
  type LadderRung,
} from '../types';

const KEY = 'metronome-ladder';
export const LADDER_BARS_MIN = 1;
export const LADDER_BARS_MAX = 32;

export const DEFAULT_LADDER: LadderConfig = {
  rungs: [...LADDER_RUNGS],
  bars: 4,
  down: true,
  stickings: ['singles'],
  accent: 'beat',
  custom: {},
};

export function clampLadderBars(n: number): number {
  return Number.isFinite(n)
    ? Math.min(LADDER_BARS_MAX, Math.max(LADDER_BARS_MIN, Math.round(n)))
    : DEFAULT_LADDER.bars;
}

/** Read stored settings, replacing anything invalid with its default. */
export function parseLadder(raw: string | null): LadderConfig {
  const d = DEFAULT_LADDER;
  let o: Record<string, unknown> = {};
  try {
    const v: unknown = raw ? JSON.parse(raw) : {};
    if (v && typeof v === 'object') o = v as Record<string, unknown>;
  } catch {
    /* corrupt: use the defaults */
  }
  // Filtering the full lists keeps the order fixed and drops unknown values.
  const pick = <T extends string>(
    all: readonly T[],
    v: unknown,
    f: T[],
  ): T[] => {
    const kept = Array.isArray(v) ? all.filter((x) => v.includes(x)) : [];
    return kept.length > 0 ? kept : f;
  };
  const custom: LadderConfig['custom'] = {};
  if (o.custom && typeof o.custom === 'object') {
    for (const rung of LADDER_RUNGS) {
      const row = (o.custom as Partial<Record<LadderRung, unknown>>)[rung];
      if (Array.isArray(row) && row.every((x) => typeof x === 'boolean')) {
        custom[rung] = row as boolean[];
      }
    }
  }
  return {
    rungs: pick(LADDER_RUNGS, o.rungs, d.rungs),
    bars: typeof o.bars === 'number' ? clampLadderBars(o.bars) : d.bars,
    down: typeof o.down === 'boolean' ? o.down : d.down,
    stickings: pick(LADDER_STICKINGS, o.stickings, d.stickings),
    accent: o.accent === 'move' || o.accent === 'custom' ? o.accent : 'beat',
    custom,
  };
}

export function loadLadder(): LadderConfig {
  return parseLadder(readLocal(KEY));
}

export function saveLadder(config: LadderConfig): void {
  writeLocal(KEY, JSON.stringify(config));
}
