import { describe, expect, it } from 'vitest';
import {
  compareItem,
  itemGlances,
  practiceKey,
  problemSpot,
  seriesFor,
  trackedItems,
  weeklyReport,
  type Tracked,
} from './trends';
import { packHits, unpackHits } from './hitLog';
import type { PerformanceSummary, ScoredHit } from './types';
import type { Session } from '../types';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 7, 12);

function perf(p: Partial<PerformanceSummary> = {}): PerformanceSummary {
  return {
    version: 1,
    source: 'midi',
    mode: 'pattern',
    latencyMs: 0,
    hits: 100,
    expected: 100,
    misses: 0,
    extras: 0,
    wrongPad: 0,
    meanOffsetMs: 5,
    sdOffsetMs: 12,
    medianAbsOffsetMs: 8,
    tightPct: 50,
    pocketPct: 70,
    accuracyPct: 100,
    velocity: null,
    byVoice: {},
    byPosition: [],
    driftMsPerMin: null,
    bars: [],
    ...p,
  };
}

function session(
  daysAgo: number,
  p?: Partial<PerformanceSummary> | null,
  extra: Partial<Session> = {},
): Session {
  const start = NOW - daysAgo * DAY;
  return {
    startTime: start,
    endTime: start + 300_000,
    durationSeconds: 300,
    mode: 'exercise',
    exerciseName: '',
    exerciseSetId: 'set',
    exerciseId: 'ex1',
    exerciseDisplayName: '#1 Single Strokes (R)',
    startBpm: 100,
    endBpm: 100,
    timeSignature: { numerator: 4, denominator: 4 },
    subdivision: 'eighth',
    barsPerRep: 2,
    targetReps: 20,
    repsCompleted: 20,
    dropoutConfig: null,
    rampConfig: null,
    completed: true,
    notes: '',
    ...(p === null ? {} : { performance: perf(p) }),
    ...extra,
  };
}

describe('practiceKey', () => {
  it('keys exercises by set+id and free sessions by label', () => {
    expect(practiceKey(session(0))).toBe('ex:set:ex1');
    expect(
      practiceKey(
        session(0, null, { mode: 'free', exerciseName: ' Warm-up ' }),
      ),
    ).toBe('free:warm-up');
  });
});

describe('series and items', () => {
  it('lists only tracked sessions, oldest first', () => {
    const ss = [
      session(1, { pocketPct: 80 }),
      session(3, { pocketPct: 60 }),
      session(2, null),
    ];
    expect(seriesFor(ss, 'ex:set:ex1').map((p) => p.pocketPct)).toEqual([
      60, 80,
    ]);
    expect(trackedItems(ss)).toHaveLength(1);
    expect(trackedItems(ss)[0].sessions).toBe(2);
  });
});

describe('compareItem', () => {
  const base = [
    session(10, { sdOffsetMs: 14 }),
    session(15, { sdOffsetMs: 14 }),
  ] as Tracked[];
  it('calls a real consistency gain an improvement', () => {
    const t = compareItem(
      'k',
      'n',
      [session(1, { sdOffsetMs: 9 })] as Tracked[],
      base,
    );
    expect(t?.direction).toBe('improved');
    expect(t?.notes[0]).toMatch(/Consistency 36% better/);
  });
  it('calls a real loss a slip', () => {
    const t = compareItem(
      'k',
      'n',
      [session(1, { sdOffsetMs: 19, pocketPct: 55 })] as Tracked[],
      base,
    );
    expect(t?.direction).toBe('slipped');
  });
  it('ignores noise', () => {
    const t = compareItem(
      'k',
      'n',
      [session(1, { sdOffsetMs: 13.5 })] as Tracked[],
      base,
    );
    expect(t?.direction).toBe('steady');
  });
  it('needs a baseline of at least two sessions', () => {
    expect(
      compareItem('k', 'n', [session(1)] as Tracked[], [base[0]]),
    ).toBeNull();
  });
});

describe('weeklyReport', () => {
  it('buckets trends and finds untouched exercises', () => {
    const ss = [
      session(1, { sdOffsetMs: 8 }),
      session(10, { sdOffsetMs: 14 }),
      session(12, { sdOffsetMs: 14 }),
      session(20, null, {
        exerciseId: 'ex2',
        exerciseDisplayName: '#2 Single Strokes (L)',
      }),
    ];
    const r = weeklyReport(ss, NOW);
    expect(r.improved.map((t) => t.key)).toEqual(['ex:set:ex1']);
    expect(r.untouched.map((u) => u.key)).toEqual(['ex:set:ex2']);
    expect(r.week.sessions).toBe(1);
    expect(r.week.pocketPct).toBe(70);
  });
});

describe('problemSpot', () => {
  it('names the position you drag most', () => {
    const ss = [
      session(1, {
        byPosition: [
          { label: '1', n: 30, meanOffsetMs: 2, sdOffsetMs: 5 },
          { label: '&', n: 30, meanOffsetMs: 14, sdOffsetMs: 6 },
        ],
      }),
    ];
    expect(problemSpot(ss, 'ex:set:ex1', NOW)).toBe(
      'You drag the “&” by 14 ms on average.',
    );
  });
  it('stays quiet when nothing stands out', () => {
    const ss = [
      session(1, {
        byPosition: [{ label: '1', n: 30, meanOffsetMs: 3, sdOffsetMs: 5 }],
      }),
    ];
    expect(problemSpot(ss, 'ex:set:ex1', NOW)).toBeNull();
  });
});

describe('hit log packing', () => {
  it('round-trips', () => {
    const hits: ScoredHit[] = [
      {
        time: 1,
        voice: 'snare',
        velocity: 90,
        note: 38,
        verdict: 'tight',
        offsetMs: 4.26,
        slot: 0,
        barIndex: 0,
        noteIndex: 0,
        subInPulse: 0,
        subsPerPulse: 2,
        accent: false,
        ghost: false,
      },
      {
        time: 1.25,
        voice: 'kick',
        velocity: 70,
        note: 36,
        verdict: 'extra',
        offsetMs: null,
        slot: null,
        barIndex: null,
        noteIndex: null,
        subInPulse: null,
        subsPerPulse: null,
        accent: false,
        ghost: false,
      },
    ];
    const out = unpackHits(packHits(7, hits));
    expect(out[0]).toMatchObject({
      tMs: 0,
      offsetMs: 4.3,
      voice: 'snare',
      verdict: 'tight',
    });
    expect(out[1]).toMatchObject({
      tMs: 250,
      offsetMs: null,
      verdict: 'extra',
    });
  });
});

describe('itemGlances', () => {
  it('takes the latest tempo overall and the latest tracked pocket %', () => {
    const sessions = [
      session(5, { pocketPct: 60 }, { endBpm: 90 }),
      session(3, { pocketPct: 75 }, { endBpm: 96 }),
      session(1, null, { endBpm: 104 }), // newest, untracked
      session(2, { pocketPct: 50 }, { exerciseId: 'ex2', endBpm: 80 }),
    ];
    const g = itemGlances(sessions);
    expect(g.get('ex:set:ex1')).toEqual({
      lastBpm: 104,
      lastAt: sessions[2].startTime,
      pocketPct: 75,
    });
    expect(g.get('ex:set:ex2')?.pocketPct).toBe(50);
  });

  it('reports a null pocket for items never tracked', () => {
    const g = itemGlances([session(1, null, { endBpm: 88 })]);
    expect(g.get('ex:set:ex1')).toMatchObject({ lastBpm: 88, pocketPct: null });
  });
});
