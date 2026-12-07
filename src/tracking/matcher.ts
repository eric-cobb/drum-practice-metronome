// Hit ↔ grid matching (SPEC §14). Pure and online: slots arrive as the
// scheduler schedules them (~100 ms ahead), hits arrive as they're played, and
// every hit gets a verdict immediately so the UI can react. Misses are only
// known once a slot's window has passed, so `sweep(now)` finalizes them.
//
// Matching rule: a hit belongs to the nearest slot within its window (half the
// grid spacing, capped). Windows never overlap, so there's one candidate.
//   pattern mode — the slot must expect the hit's drum family; each family
//     matches once per slot (ornaments allow grace notes before the main hit);
//   grid mode    — any drum matches, once per family per slot.

import { voiceFamily } from '../midi/drumMap';
import type {
  GridSlot,
  HitInput,
  MissedNote,
  ScoredHit,
  TrackingMode,
  Verdict,
} from './types';

export const TIGHT_MS = 10;
export const GOOD_MS = 25;
/** Never match a hit more than this far from a slot, even at slow tempos. */
export const MAX_WINDOW_SEC = 0.12;

interface SlotState {
  slot: GridSlot;
  /** family → index into `scored` of the primary (timed) hit */
  matched: Map<string, number>;
  finalized: boolean;
}

export function verdictFor(offsetMs: number): Verdict {
  const a = Math.abs(offsetMs);
  return a <= TIGHT_MS ? 'tight' : a <= GOOD_MS ? 'good' : 'off';
}

function windowFor(slot: GridSlot): number {
  return Math.min(slot.interval / 2, MAX_WINDOW_SEC);
}

export class Matcher {
  readonly mode: TrackingMode;
  readonly slots: SlotState[] = [];
  readonly scored: ScoredHit[] = [];
  readonly misses: MissedNote[] = [];
  /** Slots before this index are finalized (sweep progresses monotonically). */
  private sweepFrom = 0;

  constructor(mode: TrackingMode) {
    this.mode = mode;
  }

  addSlot(slot: GridSlot): void {
    this.slots.push({ slot, matched: new Map(), finalized: false });
  }

  /** Nearest slot within its window, searching back from the newest (hits are
   *  near "now", which is near the end of the list). */
  private nearest(time: number): number | null {
    let best: number | null = null;
    let bestDist = Infinity;
    for (let i = this.slots.length - 1; i >= 0; i--) {
      const s = this.slots[i].slot;
      const d = Math.abs(time - s.time);
      if (d <= windowFor(s) && d < bestDist) {
        best = i;
        bestDist = d;
      }
      if (s.time < time - MAX_WINDOW_SEC) break;
    }
    return best;
  }

  /** Score one hit. Returns the scored record (also appended to `scored`).
   *  May re-label an earlier hit as `grace` (ornaments), which is reflected
   *  in `scored`. Hits before the first slot (count-in) return null. */
  addHit(hit: HitInput): ScoredHit | null {
    if (this.slots.length === 0) return null;
    if (hit.time < this.slots[0].slot.time - MAX_WINDOW_SEC) return null;

    const idx = this.nearest(hit.time);
    const family = voiceFamily(hit.voice);
    const base: ScoredHit = {
      ...hit,
      verdict: 'extra',
      offsetMs: null,
      slot: null,
      barIndex: null,
      noteIndex: null,
      subInPulse: null,
      subsPerPulse: null,
      accent: false,
      ghost: false,
    };
    if (idx === null) return this.push(base);

    const st = this.slots[idx];
    const s = st.slot;
    const offsetMs = (hit.time - s.time) * 1000;
    const placed: ScoredHit = {
      ...base,
      offsetMs,
      slot: idx,
      barIndex: s.barIndex,
      noteIndex: s.noteIndex,
      subInPulse: s.subInPulse,
      subsPerPulse: s.subsPerPulse,
      accent: s.expected?.accent ?? false,
      ghost: s.expected?.ghost ?? false,
    };

    const expected = s.expected;
    if (expected && !expected.families.includes(family)) {
      // A rest → you played where nothing was due; a note → wrong pad.
      placed.verdict = expected.families.length === 0 ? 'extra' : 'wrong';
      return this.push(placed);
    }

    const prior = st.matched.get(family);
    if (prior === undefined) {
      placed.verdict = verdictFor(offsetMs);
      const rec = this.push(placed);
      st.matched.set(family, this.scored.length - 1);
      return rec;
    }

    // Same drum twice on one slot.
    if (expected?.ornament) {
      // Flam/drag/ruff: the hit closest to the slot is the main note; the
      // others are grace notes and don't count for timing.
      const prev = this.scored[prior];
      if (Math.abs(offsetMs) < Math.abs(prev.offsetMs ?? Infinity)) {
        prev.verdict = 'grace';
        placed.verdict = verdictFor(offsetMs);
        const rec = this.push(placed);
        st.matched.set(family, this.scored.length - 1);
        return rec;
      }
      placed.verdict = 'grace';
      return this.push(placed);
    }
    placed.verdict = 'extra';
    return this.push(placed);
  }

  private push(h: ScoredHit): ScoredHit {
    this.scored.push(h);
    return h;
  }

  /** Finalize slots whose window closed before `now`; returns new misses
   *  (pattern mode only — grid mode has no notion of a missed note). */
  sweep(now: number): MissedNote[] {
    const out: MissedNote[] = [];
    for (let i = this.sweepFrom; i < this.slots.length; i++) {
      const st = this.slots[i];
      if (st.slot.time + windowFor(st.slot) >= now) break;
      st.finalized = true;
      this.sweepFrom = i + 1;
      const exp = st.slot.expected;
      if (this.mode !== 'pattern' || !exp) continue;
      for (const family of exp.families) {
        if (!st.matched.has(family)) {
          const m: MissedNote = {
            slot: i,
            family,
            time: st.slot.time,
            barIndex: st.slot.barIndex,
            noteIndex: st.slot.noteIndex,
          };
          this.misses.push(m);
          out.push(m);
        }
      }
    }
    return out;
  }

  /** Drop slots after `time` that were scheduled but never sounded (the
   *  scheduler runs ~100 ms ahead, so a Stop leaves a few). Slots something
   *  already matched are kept. */
  truncateAfter(time: number): void {
    while (this.slots.length > this.sweepFrom) {
      const last = this.slots[this.slots.length - 1];
      if (last.slot.time <= time || last.matched.size > 0) break;
      this.slots.pop();
    }
  }

  /** Number of notes due so far in finalized slots (pattern mode). */
  expectedCount(): number {
    let n = 0;
    for (let i = 0; i < this.sweepFrom; i++) n += this.slots[i].slot.expected?.families.length ?? 0;
    return n;
  }
}
