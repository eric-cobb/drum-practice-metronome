// Latency calibration math (SPEC §14). The user plays along with a steady
// quarter-note click; each hit's raw offset from its nearest click is the sum
// of output latency, kit trigger latency, and the player's own error. The
// median over enough hits isolates the constant part (the system latency).

export const CALIBRATION_BPM = 90;
export const CALIBRATION_CLICKS = 24;
/** The first clicks are for settling in; their hits are ignored. */
export const CALIBRATION_WARMUP = 4;
/** Fewer usable hits than this → ask the user to try again. */
export const CALIBRATION_MIN_HITS = 12;
/** A spread above this (ms) means the run was too unsteady to trust. */
export const CALIBRATION_MAX_SD_MS = 30;

export interface CalibrationResult {
  ok: boolean;
  /** Median raw offset, ms (positive = hits register late). */
  latencyMs: number;
  sdMs: number;
  hits: number;
  reason?: string;
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function stdDev(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const v = values.reduce((a, b) => a + (b - mean) ** 2, 0) / (values.length - 1);
  return Math.sqrt(v);
}

/** Match each hit (s) to its nearest click (s) and summarize the offsets. One
 *  hit per click (the closest); hits more than half a beat from any click, and
 *  hits on warm-up clicks, are dropped. Outliers beyond 3× MAD are trimmed so a
 *  single flub doesn't skew the result. */
export function computeCalibration(
  clickTimes: number[],
  hitTimes: number[],
  beatSec: number,
  warmup = CALIBRATION_WARMUP,
): CalibrationResult {
  const best = new Map<number, number>(); // click index → offset ms
  for (const h of hitTimes) {
    let idx = -1;
    let dist = Infinity;
    clickTimes.forEach((c, i) => {
      const d = Math.abs(h - c);
      if (d < dist) {
        dist = d;
        idx = i;
      }
    });
    if (idx < warmup || dist > beatSec / 2) continue;
    const off = (h - clickTimes[idx]) * 1000;
    const prev = best.get(idx);
    if (prev === undefined || Math.abs(off) < Math.abs(prev)) best.set(idx, off);
  }
  const raw = [...best.values()];
  const med = median(raw);
  const mad = median(raw.map((o) => Math.abs(o - med))) || 1;
  const kept = raw.filter((o) => Math.abs(o - med) <= 3 * mad + 5);
  const latencyMs = Math.round(median(kept));
  const sdMs = Math.round(stdDev(kept) * 10) / 10;

  if (kept.length < CALIBRATION_MIN_HITS) {
    return {
      ok: false,
      latencyMs,
      sdMs,
      hits: kept.length,
      reason: `Only ${kept.length} usable hits — play one hit on every click.`,
    };
  }
  if (sdMs > CALIBRATION_MAX_SD_MS) {
    return {
      ok: false,
      latencyMs,
      sdMs,
      hits: kept.length,
      reason: `Hits were too uneven (±${sdMs} ms) to measure latency. Try again, relaxed and steady.`,
    };
  }
  return { ok: true, latencyMs, sdMs, hits: kept.length };
}
