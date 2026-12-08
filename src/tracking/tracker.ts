// Live performance tracking (SPEC §14): the glue between the scheduler's grid,
// the kit's hits, and the session recorder. One Matcher per playback run —
// pattern mode in Exercise mode (score against the notation), grid mode in
// Free mode (score against the click's subdivision grid).

import { create } from 'zustand';
import { getAudioContext, onGridTick, onSchedulerEvent } from '../audio/scheduler';
import { hitAudioTime } from '../midi/clock';
import { voiceFamily } from '../midi/drumMap';
import { onDrumHit, useMidiStore } from '../state/midi';
import { useModeStore } from '../state/mode';
import { useExerciseStore, selectCurrentExercise } from '../state/exercises';
import type { PatternEvent } from '../types';
import { GOOD_MS, Matcher } from './matcher';
import { summarize } from './summary';
import type { ExpectedNotes, MissedNote, PerformanceSummary, ScoredHit, TrackingMode } from './types';

export function expectedFromEvent(ev: PatternEvent | undefined): ExpectedNotes {
  if (!ev || ev === 'rest') return { families: [], accent: false, ghost: false };
  return {
    families: [...new Set(ev.voices.map(voiceFamily))],
    accent: ev.accent ?? false,
    ghost: ev.ghost ?? false,
    ornament: ev.ornament,
  };
}

// --- Live store (HUD) ----------------------------------------------------------

export interface RecentHit {
  offsetMs: number;
  verdict: ScoredHit['verdict'];
}

interface TrackingState {
  active: boolean;
  mode: TrackingMode | null;
  /** Matched hits so far, and how many landed within ±25 ms. */
  timed: number;
  inPocket: number;
  spurious: number;
  misses: number;
  /** Running mean offset (ms) of matched hits. */
  meanOffsetMs: number;
  /** Most recent matched hits, newest last (for the timing strip). */
  recent: RecentHit[];
}

const IDLE: TrackingState = {
  active: false,
  mode: null,
  timed: 0,
  inPocket: 0,
  spurious: 0,
  misses: 0,
  meanOffsetMs: 0,
  recent: [],
};

export const useTrackingStore = create<TrackingState>(() => ({ ...IDLE }));

/** Live pocket %: in-pocket hits over everything that counted so far. */
export function livePocketPct(s: TrackingState): number | null {
  const denom = s.timed + s.spurious + s.misses;
  return denom >= 4 ? Math.round((s.inPocket / denom) * 100) : null;
}

// --- Events for the notation overlay ------------------------------------------

export type TrackingEvent =
  | { type: 'hit'; hit: ScoredHit }
  | { type: 'miss'; miss: MissedNote }
  | { type: 'reset' };

const listeners = new Set<(e: TrackingEvent) => void>();
export function onTrackingEvent(l: (e: TrackingEvent) => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
const emit = (e: TrackingEvent) => listeners.forEach((l) => l(e));

// --- Run lifecycle -----------------------------------------------------------

const RECENT_MAX = 24;
let matcher: Matcher | null = null;
let pattern: PatternEvent[][] | null = null;
let latencyMs = 0;

function begin(): void {
  const midi = useMidiStore.getState();
  matcher = null;
  pattern = null;
  useTrackingStore.setState({ ...IDLE });
  emit({ type: 'reset' });
  if (midi.status !== 'ready' || !midi.trackingEnabled) return;

  const exercise =
    useModeStore.getState().mode === 'exercise'
      ? selectCurrentExercise(useExerciseStore.getState())
      : null;
  pattern = exercise?.pattern ?? null;
  latencyMs = midi.latencyMs;
  matcher = new Matcher(pattern ? 'pattern' : 'grid');
  useTrackingStore.setState({ active: true, mode: matcher.mode });
}

/** End the run and return its summary (null if not tracked or too little
 *  playing). Called by the session recorder when the session ends. */
export function finishTracking(): { summary: PerformanceSummary; matcher: Matcher } | null {
  const m = matcher;
  matcher = null;
  useTrackingStore.setState({ active: false });
  if (!m) return null;
  const now = getAudioContext().currentTime;
  m.truncateAfter(now - GOOD_MS / 1000);
  m.sweep(Infinity);
  const summary = summarize(m, latencyMs);
  return summary ? { summary, matcher: m } : null;
}

export function cancelTracking(): void {
  matcher = null;
  useTrackingStore.setState({ active: false });
}

function recordHit(h: ScoredHit): void {
  const s = useTrackingStore.getState();
  if (h.verdict === 'grace') return;
  if (h.verdict === 'extra' || h.verdict === 'wrong') {
    useTrackingStore.setState({ spurious: s.spurious + 1 });
    return;
  }
  const off = h.offsetMs as number;
  const timed = s.timed + 1;
  useTrackingStore.setState({
    timed,
    inPocket: s.inPocket + (Math.abs(off) <= GOOD_MS ? 1 : 0),
    meanOffsetMs: s.meanOffsetMs + (off - s.meanOffsetMs) / timed,
    recent: [...s.recent.slice(-(RECENT_MAX - 1)), { offsetMs: off, verdict: h.verdict }],
  });
}

let initialized = false;

/** Wire tracking to the scheduler and the kit. Call once at startup, before the
 *  session recorder (it calls finishTracking on session end). */
export function initTracking(): void {
  if (initialized) return;
  initialized = true;

  onSchedulerEvent((e) => {
    if (e.type === 'start') begin();
  });

  onGridTick((tick) => {
    if (!matcher) return;
    const expected = pattern ? expectedFromEvent(pattern[tick.barIndex]?.[tick.noteIndex]) : null;
    matcher.addSlot({ ...tick, expected });
    const misses = matcher.sweep(getAudioContext().currentTime - 0.02);
    if (misses.length) {
      const s = useTrackingStore.getState();
      useTrackingStore.setState({ misses: s.misses + misses.length });
      misses.forEach((miss) => emit({ type: 'miss', miss }));
    }
  });

  onDrumHit((hit) => {
    if (!matcher || !hit.voice) return;
    const time = hitAudioTime(getAudioContext(), hit.perfMs, latencyMs);
    const scored = matcher.addHit({ time, voice: hit.voice, velocity: hit.velocity, note: hit.note });
    if (!scored) return;
    recordHit(scored);
    emit({ type: 'hit', hit: scored });
  });
}
