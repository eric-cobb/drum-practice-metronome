// Per-hit log storage (SPEC §14): one row per tracked session in the `hitLogs`
// table, packed as parallel arrays so a long session stays small. Kept apart
// from the session row so the History list never loads it; it's for detailed
// review (and, later, song-mode section analysis).

import type { Voice } from '../types';
import type { ScoredHit, Verdict } from './types';

const VERDICTS: Verdict[] = ['tight', 'good', 'off', 'extra', 'wrong', 'grace'];

export interface HitLog {
  sessionId: number;
  version: 1;
  /** ms since the first hit */
  t: number[];
  /** offset in tenths of a ms; null when unmatched */
  off: (number | null)[];
  vel: number[];
  voice: Voice[];
  verdict: number[];
  bar: (number | null)[];
  note: (number | null)[];
}

export function packHits(sessionId: number, hits: ScoredHit[]): HitLog {
  const t0 = hits[0]?.time ?? 0;
  return {
    sessionId,
    version: 1,
    t: hits.map((h) => Math.round((h.time - t0) * 1000)),
    off: hits.map((h) => (h.offsetMs === null ? null : Math.round(h.offsetMs * 10))),
    vel: hits.map((h) => h.velocity),
    voice: hits.map((h) => h.voice),
    verdict: hits.map((h) => VERDICTS.indexOf(h.verdict)),
    bar: hits.map((h) => h.barIndex),
    note: hits.map((h) => h.noteIndex),
  };
}

export interface UnpackedHit {
  tMs: number;
  offsetMs: number | null;
  velocity: number;
  voice: Voice;
  verdict: Verdict;
  barIndex: number | null;
  noteIndex: number | null;
}

export function unpackHits(log: HitLog): UnpackedHit[] {
  return log.t.map((tMs, i) => ({
    tMs,
    offsetMs: log.off[i] === null ? null : (log.off[i] as number) / 10,
    velocity: log.vel[i],
    voice: log.voice[i],
    verdict: VERDICTS[log.verdict[i]] ?? 'extra',
    barIndex: log.bar[i],
    noteIndex: log.note[i],
  }));
}
