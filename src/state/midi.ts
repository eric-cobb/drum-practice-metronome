// MIDI kit state (SPEC §14): connection status, device choice, the pad map,
// and the calibrated latency. Settings persist as one JSON blob; connection
// status is runtime-only. Chrome remembers the MIDI permission, so a kit that
// was connected last time reconnects silently at startup (`initMidi`).

import { create } from 'zustand';
import { readLocal, writeLocal } from '../storage';
import type { Voice } from '../types';
import {
  connectMidi,
  isMidiSupported,
  onMidiDevices,
  onMidiHit,
  selectMidiInput,
  type MidiInputInfo,
  type RawMidiHit,
} from '../midi/midiInput';
import { voiceForNote, type DrumMapOverrides } from '../midi/drumMap';

export type MidiStatus =
  | 'unsupported'
  | 'idle'
  | 'connecting'
  | 'ready'
  | 'denied';

interface MidiSettings {
  /** Reconnect at startup (set once the user has connected successfully). */
  autoConnect: boolean;
  /** Score playing whenever a kit is connected. */
  trackingEnabled: boolean;
  /** Input id, or 'all'. */
  inputId: string;
  overrides: DrumMapOverrides;
  /** End-to-end latency subtracted from every hit (ms). */
  latencyMs: number;
  calibratedAt: number | null;
}

const DEFAULTS: MidiSettings = {
  autoConnect: false,
  trackingEnabled: true,
  inputId: 'all',
  overrides: {},
  latencyMs: 0,
  calibratedAt: null,
};

const STORAGE_KEY = 'metronome-midi';

export function parseMidiSettings(raw: string | null): MidiSettings {
  try {
    const o: unknown = raw ? JSON.parse(raw) : null;
    if (!o || typeof o !== 'object') return { ...DEFAULTS };
    const r = o as Record<string, unknown>;
    const overrides: DrumMapOverrides = {};
    if (r.overrides && typeof r.overrides === 'object') {
      for (const [k, v] of Object.entries(
        r.overrides as Record<string, unknown>,
      )) {
        const n = Number(k);
        if (
          Number.isInteger(n) &&
          n >= 0 &&
          n <= 127 &&
          (v === null || typeof v === 'string')
        ) {
          overrides[n] = v as Voice | null;
        }
      }
    }
    return {
      autoConnect:
        typeof r.autoConnect === 'boolean'
          ? r.autoConnect
          : DEFAULTS.autoConnect,
      trackingEnabled:
        typeof r.trackingEnabled === 'boolean'
          ? r.trackingEnabled
          : DEFAULTS.trackingEnabled,
      inputId: typeof r.inputId === 'string' ? r.inputId : DEFAULTS.inputId,
      overrides,
      latencyMs:
        typeof r.latencyMs === 'number' && Number.isFinite(r.latencyMs)
          ? Math.max(-200, Math.min(300, r.latencyMs))
          : DEFAULTS.latencyMs,
      calibratedAt: typeof r.calibratedAt === 'number' ? r.calibratedAt : null,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

/** A hit as the rest of the app sees it: raw MIDI plus the mapped voice. */
export interface DrumHit extends RawMidiHit {
  voice: Voice | null;
}

interface MidiState extends MidiSettings {
  status: MidiStatus;
  inputs: MidiInputInfo[];
  /** The voice waiting for its pad in the learn flow, or null. */
  learning: Voice | null;
  lastHit: DrumHit | null;

  connect: () => Promise<void>;
  selectInput: (id: string) => void;
  setTrackingEnabled: (on: boolean) => void;
  startLearning: (voice: Voice) => void;
  cancelLearning: () => void;
  /** Stop mapping a note (e.g. a pad you don't want scored). */
  setOverride: (note: number, voice: Voice | null) => void;
  resetMapping: () => void;
  setLatency: (ms: number, calibrated: boolean) => void;
}

function persist(s: MidiState): void {
  const settings: MidiSettings = {
    autoConnect: s.autoConnect,
    trackingEnabled: s.trackingEnabled,
    inputId: s.inputId,
    overrides: s.overrides,
    latencyMs: s.latencyMs,
    calibratedAt: s.calibratedAt,
  };
  writeLocal(STORAGE_KEY, JSON.stringify(settings));
}

export const useMidiStore = create<MidiState>((set, get) => ({
  ...parseMidiSettings(readLocal(STORAGE_KEY)),
  status: isMidiSupported() ? 'idle' : 'unsupported',
  inputs: [],
  learning: null,
  lastHit: null,

  connect: async () => {
    if (!isMidiSupported()) return;
    set({ status: 'connecting' });
    try {
      const inputs = await connectMidi();
      selectMidiInput(get().inputId);
      set({ status: 'ready', inputs, autoConnect: true });
      persist(get());
    } catch {
      set({ status: 'denied', autoConnect: false });
      persist(get());
    }
  },
  selectInput: (id) => {
    selectMidiInput(id);
    set({ inputId: id });
    persist(get());
  },
  setTrackingEnabled: (on) => {
    set({ trackingEnabled: on });
    persist(get());
  },
  startLearning: (voice) => set({ learning: voice }),
  cancelLearning: () => set({ learning: null }),
  setOverride: (note, voice) => {
    set({ overrides: { ...get().overrides, [note]: voice } });
    persist(get());
  },
  resetMapping: () => {
    set({ overrides: {}, learning: null });
    persist(get());
  },
  setLatency: (ms, calibrated) => {
    set({
      latencyMs: Math.round(ms),
      calibratedAt: calibrated ? Date.now() : get().calibratedAt,
    });
    persist(get());
  },
}));

type DrumHitListener = (hit: DrumHit) => void;
const drumHitListeners = new Set<DrumHitListener>();

/** Subscribe to mapped kit hits (after the learn flow has had its turn). */
export function onDrumHit(listener: DrumHitListener): () => void {
  drumHitListeners.add(listener);
  return () => drumHitListeners.delete(listener);
}

let initialized = false;

/** Wire raw MIDI to the store: pad-learn, last-hit display, and the mapped
 *  drum-hit stream. Reconnects at startup if the user connected before. */
export function initMidi(): void {
  if (initialized) return;
  initialized = true;

  onMidiDevices((inputs) => useMidiStore.setState({ inputs }));
  onMidiHit((raw) => {
    const state = useMidiStore.getState();
    if (state.learning) {
      // Learn: this note now means the waiting voice. A learned hit isn't
      // forwarded as playing.
      useMidiStore.setState({
        overrides: { ...state.overrides, [raw.note]: state.learning },
        learning: null,
        lastHit: { ...raw, voice: state.learning },
      });
      persist(useMidiStore.getState());
      return;
    }
    const hit: DrumHit = {
      ...raw,
      voice: voiceForNote(raw.note, state.overrides),
    };
    useMidiStore.setState({ lastHit: hit });
    drumHitListeners.forEach((l) => l(hit));
  });

  if (useMidiStore.getState().autoConnect)
    void useMidiStore.getState().connect();
}
