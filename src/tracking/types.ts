// Performance-tracking types (SPEC §14). Times are AudioContext seconds;
// offsets are milliseconds, positive = late (dragging), negative = early
// (rushing).

import type { LadderRung, Ornament, Voice } from '../types';

/** What a slot expects in pattern mode. An empty `families` list is a rest. */
export interface ExpectedNotes {
  families: string[];
  accent: boolean;
  ghost: boolean;
  ornament?: Ornament;
}

/** One position on the grid, published by the scheduler as it schedules it. */
export interface GridSlot {
  time: number;
  /** Bar within the rep (indexes the exercise pattern) and note within it. */
  barIndex: number;
  noteIndex: number;
  /** Absolute bar since playback began. */
  barCount: number;
  /** Tick within the felt pulse (0 = on the beat) and ticks per pulse. */
  subInPulse: number;
  subsPerPulse: number;
  /** Seconds to the next slot (the grid spacing at the current tempo). */
  interval: number;
  /** Pattern mode: what should be played here. Null = grid mode (anything). */
  expected: ExpectedNotes | null;
  /** Subdivision-ladder step this slot belongs to (SPEC §6a). */
  rung?: LadderRung;
}

export interface HitInput {
  time: number;
  voice: Voice;
  velocity: number;
  note: number;
}

/** tight ≤ 10 ms, good ≤ 25 ms, off = matched but outside that, extra = no
 *  note was due (or a duplicate), wrong = a note was due on a different pad,
 *  grace = an ornament's grace note (not scored for timing). */
export type Verdict = 'tight' | 'good' | 'off' | 'extra' | 'wrong' | 'grace';

export interface ScoredHit extends HitInput {
  verdict: Verdict;
  /** Offset from the slot it was matched to; null when no slot was in range. */
  offsetMs: number | null;
  slot: number | null;
  barIndex: number | null;
  noteIndex: number | null;
  subInPulse: number | null;
  subsPerPulse: number | null;
  accent: boolean;
  ghost: boolean;
}

export interface MissedNote {
  slot: number;
  family: string;
  time: number;
  barIndex: number;
  noteIndex: number;
}

export type TrackingMode = 'pattern' | 'grid';

export interface OffsetStats {
  n: number;
  meanOffsetMs: number;
  sdOffsetMs: number;
}

/** Saved with each tracked session (Session.performance). Compact on purpose:
 *  everything the History trends need, without the per-hit log. */
export interface PerformanceSummary {
  version: 1;
  source: 'midi';
  mode: TrackingMode;
  latencyMs: number;
  /** Hits matched to a slot (tight + good + off). */
  hits: number;
  /** Pattern mode: notes the exercise called for. Null in grid mode. */
  expected: number | null;
  misses: number;
  extras: number;
  wrongPad: number;
  /** Push/drag tendency: + late, − early. */
  meanOffsetMs: number;
  /** Consistency: spread of offsets. Lower is better. */
  sdOffsetMs: number;
  medianAbsOffsetMs: number;
  /** Share of matched hits within ±10 ms. */
  tightPct: number;
  /** Share of everything (due notes + spurious hits) landed within ±25 ms. */
  pocketPct: number;
  /** Pattern mode: share of due notes that were played on the right pad. */
  accuracyPct: number | null;
  velocity: {
    mean: number;
    /** Coefficient of variation of unaccented hits: evenness. */
    cv: number;
    /** Mean accented ÷ mean unaccented velocity (null without both). */
    accentRatio: number | null;
  } | null;
  byVoice: Record<string, OffsetStats & { meanVelocity: number }>;
  /** Per position within the beat ("1", "e", "&", "a"…): where you rush/drag. */
  byPosition: (OffsetStats & { label: string })[];
  /** Tempo drift over the session: offset change per minute (null if short). */
  driftMsPerMin: number | null;
  /** Per absolute bar, for in-session charts. */
  bars: (OffsetStats & { bar: number })[];
}
