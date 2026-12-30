// Top-level mode (Free / Exercise) — SPEC §3.
//
// Switching into Exercise mode snapshots the current (Free) metronome config and
// then pushes the active exercise's settings into the metronome; switching back
// restores the snapshot, so dipping into Exercise mode doesn't clobber a warm-up
// tempo. The snapshot is in-memory only for now (persistence is SPEC §8 / later).
//
// The mode itself IS persisted to localStorage so a browser refresh stays on the
// exercise page rather than dropping back to the Free metronome — the active
// exercise's config is re-applied at startup by initSets regardless of mode.
//
// Stopping playback on a mode switch (SPEC §3) is done by the toggle component,
// which owns the scheduler call — keeping the scheduler out of the stores.

import { create } from 'zustand';
import type { MetronomeConfig, Mode } from '../types';
import { useMetronomeStore } from './metronome';
import { appTempo, useExerciseStore } from './exercises';
import { readLocal, writeLocal } from '../storage';

const STORAGE_KEY = 'metronome-mode';

function loadMode(): Mode {
  const stored = readLocal(STORAGE_KEY);
  return stored === 'exercise' || stored === 'free' ? stored : 'free';
}

function captureMetronomeConfig(): MetronomeConfig {
  const s = useMetronomeStore.getState();
  return {
    bpm: s.bpm,
    timeSignature: s.timeSignature,
    subdivision: s.subdivision,
    barsPerRep: s.barsPerRep,
    targetReps: s.targetReps,
    accentPattern: s.accentPattern,
    dropout: s.dropout,
    ramp: s.ramp,
    ladder: s.ladder,
  };
}

interface ModeState {
  mode: Mode;
  /** Free-mode config saved when entering Exercise mode, restored on return. */
  freeSnapshot: MetronomeConfig | null;
  setMode: (mode: Mode) => void;
  toggleMode: () => void;
}

export const useModeStore = create<ModeState>((set, get) => ({
  mode: loadMode(),
  freeSnapshot: null,

  setMode: (mode) => {
    if (mode === get().mode) return;
    writeLocal(STORAGE_KEY, mode);
    if (mode === 'exercise') {
      set({ freeSnapshot: captureMetronomeConfig() });
      useExerciseStore.getState().applyCurrentToMetronome();
      // Dropout, ramp and ladder are Free-mode only (SPEC §5–6a); force them off in
      // Exercise mode (restored from the snapshot on return to Free).
      useMetronomeStore.getState().setDropout(null);
      useMetronomeStore.getState().setRamp(null);
      useMetronomeStore.getState().setLadder(null);
    } else {
      const snapshot = get().freeSnapshot;
      // Mode is still 'exercise' at this point; mark this as the app's own
      // tempo change so it isn't saved as a manual tempo for the exercise.
      if (snapshot)
        appTempo(() => useMetronomeStore.getState().applyConfig(snapshot));
    }
    set({ mode });
  },

  toggleMode: () => get().setMode(get().mode === 'free' ? 'exercise' : 'free'),
}));
