// Plays an exercise so the user can hear it before practicing it. Separate from
// the scheduler on purpose: a preview never counts reps, logs a session, feeds
// MIDI scoring or changes any metronome setting. It only shares the
// AudioContext, and it gives way as soon as the metronome starts.

import { create } from 'zustand';
import { useMetronomeStore } from '../state/metronome';
import { usePreferences } from '../state/preferences';
import { selectCurrentExercise, useExerciseStore } from '../state/exercises';
import { useUiStore } from '../state/ui';
import type { Exercise } from '../types';
import { playDrum } from './drumKit';
import { loadSamples, sampleKey } from './drumSamples';
import { buildPreviewPlan, previewReps } from './previewPattern';
import { getAudioContext, onSchedulerEvent } from './scheduler';
import { playClick } from './sounds';

/** Room before the first downbeat for grace notes, and for the audio to wake. */
const LEAD_SEC = 0.15;
/** Let the last stroke ring before the output closes. */
const TAIL_SEC = 0.5;
/** The beat sits well under the drums: a reference, not part of the rudiment. */
const BEAT_LEVEL = 0.3;

interface PreviewState {
  /** The exercise object being previewed (ids repeat across sets). */
  playing: Exercise | null;
}
export const usePreviewStore = create<PreviewState>(() => ({ playing: null }));

/** Current note while a preview plays; null when it ends. */
export type PreviewNote = { barIndex: number; noteIndexInBar: number } | null;
const noteListeners = new Set<(note: PreviewNote) => void>();
export function onPreviewNote(fn: (note: PreviewNote) => void): () => void {
  noteListeners.add(fn);
  return () => noteListeners.delete(fn);
}

let output: GainNode | null = null;
let timers: number[] = [];
let generation = 0;

export function stopPreview(): void {
  generation += 1;
  timers.forEach((id) => window.clearTimeout(id));
  timers = [];
  if (output) {
    // Everything is scheduled up front, so cutting the output is the stop.
    // The short fade avoids a pop.
    const out = output;
    output = null;
    out.gain.setTargetAtTime(0, out.context.currentTime, 0.008);
    window.setTimeout(() => out.disconnect(), 80);
  }
  if (usePreviewStore.getState().playing) {
    usePreviewStore.setState({ playing: null });
    noteListeners.forEach((fn) => fn(null));
  }
}

/** Play `exercise` a few times through at `bpm`. Call from a user gesture. */
export async function startPreview(
  exercise: Exercise,
  bpm: number,
): Promise<void> {
  if (useMetronomeStore.getState().isPlaying) return;
  stopPreview();
  const gen = generation;
  usePreviewStore.setState({ playing: exercise });

  const repSeconds = buildPreviewPlan(exercise, bpm).duration;
  const plan = buildPreviewPlan(exercise, bpm, previewReps(repSeconds));

  const ctx = getAudioContext();
  await Promise.all([
    ctx.state === 'running' ? undefined : ctx.resume(),
    loadSamples(
      ctx,
      plan.strokes.map((s) => sampleKey(s.voice, s.hand)),
    ),
  ]);
  if (gen !== generation) return; // stopped while loading

  const master = ctx.createGain();
  master.gain.value = usePreferences.getState().masterVolume;
  // Accents stacked with a kick or crash can exceed full scale.
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.08;
  master.connect(limiter).connect(ctx.destination);
  output = master;

  // playClick applies the master volume itself, so it bypasses `master`'s
  // level by dividing it out here.
  const clicks = ctx.createGain();
  clicks.gain.value = BEAT_LEVEL / Math.max(master.gain.value, 0.0001);
  clicks.connect(master);

  const t0 = ctx.currentTime + LEAD_SEC;
  const turns = new Map<string, number>();
  for (const s of plan.strokes) {
    const key = sampleKey(s.voice, s.hand);
    const turn = turns.get(key) ?? 0;
    turns.set(key, turn + 1);
    playDrum(
      ctx,
      master,
      s,
      t0 + s.time,
      s.chokeAt === undefined ? undefined : t0 + s.chokeAt,
      turn,
    );
  }
  for (const b of plan.beats) {
    playClick(
      ctx,
      t0 + b.time,
      b.downbeat ? 'accent' : 'beat',
      undefined,
      clicks,
    );
  }

  const at = (time: number, fn: () => void) =>
    timers.push(window.setTimeout(fn, (LEAD_SEC + time) * 1000));
  for (const n of plan.notes) {
    at(n.time, () =>
      noteListeners.forEach((fn) =>
        fn({ barIndex: n.barIndex, noteIndexInBar: n.noteIndex }),
      ),
    );
  }
  at(plan.duration + TAIL_SEC, stopPreview);
}

export function togglePreview(exercise: Exercise, bpm: number): void {
  if (usePreviewStore.getState().playing === exercise) stopPreview();
  else void startPreview(exercise, bpm);
}

// The metronome always wins: starting it (button, Space, auto-advance) ends
// the preview.
onSchedulerEvent((event) => {
  if (event.type === 'start') stopPreview();
});

// Views stay mounted while hidden, so moving to another view or exercise has
// to end it explicitly.
useUiStore.subscribe((s, prev) => {
  if (s.activeView !== prev.activeView) stopPreview();
});
useExerciseStore.subscribe((s, prev) => {
  if (selectCurrentExercise(s) !== selectCurrentExercise(prev)) stopPreview();
});
