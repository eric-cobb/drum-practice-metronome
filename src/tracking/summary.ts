// Session summary (SPEC §14): reduce a matcher's scored hits and misses to the
// handful of numbers saved with the session and charted over time.

import { median, stdDev } from '../midi/calibration';
import { LADDER_RUNG_LABELS, LADDER_RUNGS } from '../types';
import { GOOD_MS, TIGHT_MS, type Matcher } from './matcher';
import type { OffsetStats, PerformanceSummary, ScoredHit } from './types';

/** Fewer matched hits than this and the session isn't worth scoring (e.g. the
 *  kit was on but you practiced on a pad). */
export const MIN_SCORED_HITS = 8;

const POSITION_LABELS: Record<number, string[]> = {
  1: ['1'],
  2: ['1', '&'],
  3: ['1', 'trip', 'let'],
  4: ['1', 'e', '&', 'a'],
  6: ['1', '2', '3', '4', '5', '6'],
};

export function positionLabel(
  subInPulse: number,
  subsPerPulse: number,
): string {
  return POSITION_LABELS[subsPerPulse]?.[subInPulse] ?? String(subInPulse + 1);
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const mean = (xs: number[]) =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;

export function offsetStats(offsets: number[]): OffsetStats {
  return {
    n: offsets.length,
    meanOffsetMs: round1(mean(offsets)),
    sdOffsetMs: round1(stdDev(offsets)),
  };
}

const isTimed = (h: ScoredHit) =>
  h.verdict === 'tight' || h.verdict === 'good' || h.verdict === 'off';

/** Least-squares slope of offset (ms) against time (min). */
function slopePerMinute(points: { t: number; y: number }[]): number {
  const n = points.length;
  const mt = mean(points.map((p) => p.t));
  const my = mean(points.map((p) => p.y));
  let num = 0;
  let den = 0;
  for (const p of points) {
    num += (p.t - mt) * (p.y - my);
    den += (p.t - mt) ** 2;
  }
  return n > 1 && den > 0 ? num / den : 0;
}

function groupStats<K>(
  hits: ScoredHit[],
  key: (h: ScoredHit) => K,
): Map<K, ScoredHit[]> {
  const m = new Map<K, ScoredHit[]>();
  for (const h of hits) {
    const k = key(h);
    const arr = m.get(k);
    if (arr) arr.push(h);
    else m.set(k, [h]);
  }
  return m;
}

/** Summarize a finished (fully swept) matcher. Null when there's too little
 *  playing to score. */
export function summarize(
  matcher: Matcher,
  latencyMs: number,
): PerformanceSummary | null {
  const all = matcher.scored;
  const timed = all.filter(isTimed);
  if (timed.length < MIN_SCORED_HITS) return null;

  const offsets = timed.map((h) => h.offsetMs as number);
  const tight = timed.filter(
    (h) => Math.abs(h.offsetMs as number) <= TIGHT_MS,
  ).length;
  const inPocket = timed.filter(
    (h) => Math.abs(h.offsetMs as number) <= GOOD_MS,
  ).length;
  const extras = all.filter((h) => h.verdict === 'extra').length;
  const wrongPad = all.filter((h) => h.verdict === 'wrong').length;
  const pattern = matcher.mode === 'pattern';
  const expected = pattern ? matcher.expectedCount() : null;
  const misses = matcher.misses.length;
  const denom =
    (pattern ? (expected ?? 0) : timed.length) +
    extras +
    (pattern ? wrongPad : 0);

  // Dynamics: evenness over plain (unaccented, non-ghost) hits.
  const plain = timed
    .filter((h) => !h.accent && !h.ghost)
    .map((h) => h.velocity);
  const accented = timed.filter((h) => h.accent).map((h) => h.velocity);
  const plainMean = mean(plain);
  const velocity = timed.length
    ? {
        mean: round1(mean(timed.map((h) => h.velocity))),
        cv:
          plain.length > 1 && plainMean > 0
            ? Math.round((stdDev(plain) / plainMean) * 1000) / 1000
            : 0,
        accentRatio:
          accented.length >= 3 && plain.length >= 3 && plainMean > 0
            ? Math.round((mean(accented) / plainMean) * 100) / 100
            : null,
      }
    : null;

  const byVoice: PerformanceSummary['byVoice'] = {};
  for (const [voice, hs] of groupStats(timed, (h) => h.voice)) {
    byVoice[voice] = {
      ...offsetStats(hs.map((h) => h.offsetMs as number)),
      meanVelocity: round1(mean(hs.map((h) => h.velocity))),
    };
  }

  // On a ladder, "the & of the beat" means something different at every step, so
  // timing is broken down by step instead.
  const byRung = groupStats(
    timed,
    (h) => matcher.slots[h.slot as number].slot.rung,
  );
  const rungs = LADDER_RUNGS.flatMap((rung) => {
    const hs = byRung.get(rung);
    return hs
      ? [
          {
            label: LADDER_RUNG_LABELS[rung],
            ...offsetStats(hs.map((h) => h.offsetMs as number)),
          },
        ]
      : [];
  });

  const byPosition =
    rungs.length > 0
      ? rungs
      : [...groupStats(timed, (h) => `${h.subsPerPulse}:${h.subInPulse}`)]
          .map(([, hs]) => ({
            label: positionLabel(
              hs[0].subInPulse ?? 0,
              hs[0].subsPerPulse ?? 1,
            ),
            sub: hs[0].subInPulse ?? 0,
            ...offsetStats(hs.map((h) => h.offsetMs as number)),
          }))
          .sort((a, b) => a.sub - b.sub)
          .map(({ sub: _sub, ...rest }) => {
            void _sub;
            return rest;
          });

  const t0 = timed[0].time;
  const durationMin = (timed[timed.length - 1].time - t0) / 60;
  const driftMsPerMin =
    timed.length >= 20 && durationMin >= 1 / 3
      ? round1(
          slopePerMinute(
            timed.map((h) => ({
              t: (h.time - t0) / 60,
              y: h.offsetMs as number,
            })),
          ),
        )
      : null;

  const bars = [
    ...groupStats(timed, (h) => matcher.slots[h.slot as number].slot.barCount),
  ]
    .map(([bar, hs]) => ({
      bar,
      ...offsetStats(hs.map((h) => h.offsetMs as number)),
    }))
    .sort((a, b) => a.bar - b.bar);

  return {
    version: 1,
    source: 'midi',
    mode: matcher.mode,
    latencyMs,
    hits: timed.length,
    expected,
    misses,
    extras,
    wrongPad,
    meanOffsetMs: round1(mean(offsets)),
    sdOffsetMs: round1(stdDev(offsets)),
    medianAbsOffsetMs: round1(median(offsets.map(Math.abs))),
    tightPct: Math.round((tight / timed.length) * 100),
    pocketPct: denom > 0 ? Math.round((inPocket / denom) * 100) : 0,
    accuracyPct:
      pattern && expected
        ? Math.round(((expected - misses) / expected) * 100)
        : null,
    velocity,
    byVoice,
    byPosition,
    driftMsPerMin,
    bars,
  };
}
