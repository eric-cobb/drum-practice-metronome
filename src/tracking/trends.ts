// Long-term progress from tracked sessions (SPEC §14). Pure: takes the session
// log, returns series for charts and a weekly report of what improved, what
// slipped, and what hasn't been touched. "Recent" is the last 7 days; the
// baseline is the 28 days before that.

import type { Session } from '../types';
import { LADDER_RUNG_LABELS } from '../types';
import { sessionLabel } from '../state/sessions';
import type { PerformanceSummary } from './types';

const DAY = 86_400_000;
export const RECENT_DAYS = 7;
export const BASELINE_DAYS = 28;
export const UNTOUCHED_DAYS = 14;

/** Thresholds for calling a change real rather than day-to-day noise. */
const SD_REL = 0.15; // consistency: 15 % …
const SD_ABS_MS = 1.5; // … and at least 1.5 ms
const POCKET_PTS = 5;
const MEAN_ABS_MS = 4;

export type Tracked = Session & { performance: PerformanceSummary };

export const isTracked = (s: Session): s is Tracked => !!s.performance;

/** What a session is practice OF: an exercise, or a named Free-mode session. */
export function practiceKey(s: Session): string {
  if (s.mode === 'exercise' && s.exerciseSetId && s.exerciseId) {
    return `ex:${s.exerciseSetId}:${s.exerciseId}`;
  }
  return `free:${s.exerciseName.trim().toLowerCase() || 'untitled'}`;
}

export interface SeriesPoint {
  t: number;
  bpm: number;
  pocketPct: number;
  sdOffsetMs: number;
  meanOffsetMs: number;
  accuracyPct: number | null;
  hits: number;
}

export interface PracticeItem {
  key: string;
  name: string;
  sessions: number;
  lastAt: number;
}

/** Tracked practice items, most recently practiced first. */
export function trackedItems(sessions: Session[]): PracticeItem[] {
  const m = new Map<string, PracticeItem>();
  for (const s of sessions) {
    if (!isTracked(s)) continue;
    const key = practiceKey(s);
    const item = m.get(key);
    if (item) {
      item.sessions += 1;
      item.lastAt = Math.max(item.lastAt, s.startTime);
    } else {
      m.set(key, {
        key,
        name: sessionLabel(s),
        sessions: 1,
        lastAt: s.startTime,
      });
    }
  }
  return [...m.values()].sort((a, b) => b.lastAt - a.lastAt);
}

export function seriesFor(sessions: Session[], key: string): SeriesPoint[] {
  return sessions
    .filter(isTracked)
    .filter((s) => practiceKey(s) === key)
    .sort((a, b) => a.startTime - b.startTime)
    .map((s) => ({
      t: s.startTime,
      bpm: s.endBpm,
      pocketPct: s.performance.pocketPct,
      sdOffsetMs: s.performance.sdOffsetMs,
      meanOffsetMs: s.performance.meanOffsetMs,
      accuracyPct: s.performance.accuracyPct,
      hits: s.performance.hits,
    }));
}

interface Agg {
  sd: number;
  pocket: number;
  mean: number;
  bpm: number;
  sessions: number;
}

/** Hit-weighted averages, so a 20-second false start counts less than a
 *  10-minute session. */
function aggregate(ss: Tracked[]): Agg | null {
  const w = ss.reduce((n, s) => n + s.performance.hits, 0);
  if (!ss.length || w === 0) return null;
  const avg = (f: (s: Tracked) => number) =>
    ss.reduce((n, s) => n + f(s) * s.performance.hits, 0) / w;
  return {
    sd: avg((s) => s.performance.sdOffsetMs),
    pocket: avg((s) => s.performance.pocketPct),
    mean: avg((s) => s.performance.meanOffsetMs),
    bpm: avg((s) => s.endBpm),
    sessions: ss.length,
  };
}

export interface Trend {
  key: string;
  name: string;
  direction: 'improved' | 'slipped' | 'steady';
  recent: Agg;
  baseline: Agg;
  /** Human-readable changes, most important first. */
  notes: string[];
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export function compareItem(
  key: string,
  name: string,
  recent: Tracked[],
  baseline: Tracked[],
): Trend | null {
  const a = aggregate(recent);
  const b = aggregate(baseline);
  if (!a || !b || b.sessions < 2) return null;

  let score = 0;
  const notes: string[] = [];
  const sdDelta = a.sd - b.sd;
  if (
    Math.abs(sdDelta) >= SD_ABS_MS &&
    Math.abs(sdDelta) / Math.max(b.sd, 1) >= SD_REL
  ) {
    const pct = Math.round((Math.abs(sdDelta) / Math.max(b.sd, 1)) * 100);
    notes.push(
      sdDelta < 0
        ? `Consistency ${pct}% better (±${r1(b.sd)} → ±${r1(a.sd)} ms)`
        : `Consistency ${pct}% worse (±${r1(b.sd)} → ±${r1(a.sd)} ms)`,
    );
    score += sdDelta < 0 ? 2 : -2;
  }
  const pocketDelta = a.pocket - b.pocket;
  if (Math.abs(pocketDelta) >= POCKET_PTS) {
    notes.push(
      `In the pocket ${Math.round(b.pocket)}% → ${Math.round(a.pocket)}%`,
    );
    score += pocketDelta > 0 ? 1 : -1;
  }
  const meanDelta = Math.abs(a.mean) - Math.abs(b.mean);
  if (Math.abs(meanDelta) >= MEAN_ABS_MS) {
    const feel = (m: number) =>
      m >= 0 ? `${r1(m)} ms late` : `${r1(-m)} ms early`;
    notes.push(
      `${meanDelta < 0 ? 'Less' : 'More'} push/drag (${feel(b.mean)} → ${feel(a.mean)})`,
    );
    score += meanDelta < 0 ? 1 : -1;
  }
  const bpmDelta = Math.round(a.bpm - b.bpm);
  if (Math.abs(bpmDelta) >= 5) {
    notes.push(
      `${bpmDelta > 0 ? 'Faster' : 'Slower'} tempo (${Math.round(b.bpm)} → ${Math.round(a.bpm)} BPM)`,
    );
  }

  return {
    key,
    name,
    direction: score > 0 ? 'improved' : score < 0 ? 'slipped' : 'steady',
    recent: a,
    baseline: b,
    notes,
  };
}

export interface WeeklyReport {
  improved: Trend[];
  slipped: Trend[];
  steady: Trend[];
  /** Practiced before (tracked or not) but not in the last UNTOUCHED_DAYS. */
  untouched: PracticeItem[];
  week: { sessions: number; minutes: number; pocketPct: number | null };
}

export function weeklyReport(sessions: Session[], now: number): WeeklyReport {
  const recentFrom = now - RECENT_DAYS * DAY;
  const baselineFrom = recentFrom - BASELINE_DAYS * DAY;
  const byKey = new Map<
    string,
    { name: string; recent: Tracked[]; baseline: Tracked[] }
  >();
  for (const s of sessions) {
    if (!isTracked(s) || s.startTime < baselineFrom) continue;
    const key = practiceKey(s);
    const g = byKey.get(key) ?? {
      name: sessionLabel(s),
      recent: [],
      baseline: [],
    };
    (s.startTime >= recentFrom ? g.recent : g.baseline).push(s);
    byKey.set(key, g);
  }
  const trends = [...byKey].flatMap(([key, g]) => {
    const t = compareItem(key, g.name, g.recent, g.baseline);
    return t ? [t] : [];
  });

  const last = new Map<string, PracticeItem>();
  for (const s of sessions) {
    const key = practiceKey(s);
    const item = last.get(key);
    if (!item || s.startTime > item.lastAt) {
      last.set(key, {
        key,
        name: sessionLabel(s),
        sessions: (item?.sessions ?? 0) + 1,
        lastAt: s.startTime,
      });
    } else item.sessions += 1;
  }
  const untouched = [...last.values()]
    .filter(
      (i) => i.key.startsWith('ex:') && i.lastAt < now - UNTOUCHED_DAYS * DAY,
    )
    .sort((a, b) => b.lastAt - a.lastAt)
    .slice(0, 6);

  const week = sessions.filter((s) => s.startTime >= recentFrom);
  const weekTracked = week.filter(isTracked);
  const agg = aggregate(weekTracked);
  return {
    improved: trends.filter((t) => t.direction === 'improved'),
    slipped: trends.filter((t) => t.direction === 'slipped'),
    steady: trends.filter((t) => t.direction === 'steady'),
    untouched,
    week: {
      sessions: week.length,
      minutes: Math.round(week.reduce((n, s) => n + s.durationSeconds, 0) / 60),
      pocketPct: agg ? Math.round(agg.pocket) : null,
    },
  };
}

/** Ladder sessions break timing down by subdivision, not beat position. */
const LADDER_LABELS = new Set(Object.values(LADDER_RUNG_LABELS));

/** The single biggest timing habit across an item's recent sessions, e.g.
 *  "You drag the “&” by 14 ms". Null when nothing stands out. */
export function problemSpot(
  sessions: Session[],
  key: string,
  now: number,
): string | null {
  const recent = sessions
    .filter(isTracked)
    .filter(
      (s) =>
        practiceKey(s) === key &&
        s.startTime >= now - (RECENT_DAYS + BASELINE_DAYS) * DAY,
    );
  const pos = new Map<string, { n: number; sum: number }>();
  for (const s of recent) {
    for (const p of s.performance.byPosition) {
      const e = pos.get(p.label) ?? { n: 0, sum: 0 };
      e.n += p.n;
      e.sum += p.meanOffsetMs * p.n;
      pos.set(p.label, e);
    }
  }
  let worst: { label: string; mean: number } | null = null;
  for (const [label, e] of pos) {
    if (e.n < 20) continue;
    const mean = e.sum / e.n;
    if (!worst || Math.abs(mean) > Math.abs(worst.mean))
      worst = { label, mean };
  }
  if (!worst || Math.abs(worst.mean) < 8) return null;
  const ms = Math.round(Math.abs(worst.mean));
  const { label } = worst;
  const where =
    label === '1'
      ? 'the beat'
      : LADDER_LABELS.has(label)
        ? `${label.toLowerCase()}s`
        : `the “${label}”`;
  return `You ${worst.mean > 0 ? 'drag' : 'rush'} ${where} by ${ms} ms on average.`;
}

/** At-a-glance numbers for one practice item (Library cards). */
export interface ItemGlance {
  /** Tempo of the most recent session. */
  lastBpm: number;
  lastAt: number;
  /** Pocket % of the most recent *tracked* session, or null if never tracked. */
  pocketPct: number | null;
}

/** Latest tempo and latest tracked pocket % per practice item, keyed by
 *  `practiceKey`. One pass; order of `sessions` doesn't matter. */
export function itemGlances(sessions: Session[]): Map<string, ItemGlance> {
  const out = new Map<string, ItemGlance & { pocketAt: number }>();
  for (const s of sessions) {
    const key = practiceKey(s);
    const g = out.get(key) ?? {
      lastBpm: s.endBpm,
      lastAt: -1,
      pocketPct: null,
      pocketAt: -1,
    };
    if (s.startTime > g.lastAt) {
      g.lastAt = s.startTime;
      g.lastBpm = s.endBpm;
    }
    if (isTracked(s) && s.startTime > g.pocketAt) {
      g.pocketAt = s.startTime;
      g.pocketPct = s.performance.pocketPct;
    }
    out.set(key, g);
  }
  return new Map(
    [...out].map(([k, g]) => [
      k,
      { lastBpm: g.lastBpm, lastAt: g.lastAt, pocketPct: g.pocketPct },
    ]),
  );
}
