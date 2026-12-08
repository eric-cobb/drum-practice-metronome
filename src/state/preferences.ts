// App-level sound + display preferences (Settings → Sound / Display). Persisted
// as one JSON blob in localStorage. Read imperatively by the audio layer
// (`usePreferences.getState()` at schedule time), so a change applies to the
// next scheduled click with no extra wiring.

import { create } from 'zustand';
import { readLocal, writeLocal } from '../storage';

export type ClickSound = 'classic' | 'woodblock' | 'stick' | 'cowbell' | 'beep';

export const CLICK_SOUNDS: { value: ClickSound; label: string }[] = [
  { value: 'classic', label: 'Classic' },
  { value: 'woodblock', label: 'Woodblock' },
  { value: 'stick', label: 'Stick' },
  { value: 'cowbell', label: 'Cowbell' },
  { value: 'beep', label: 'Beep' },
];

/** Master volume can go above 100% — a click has to cut through a live kit. */
export const MASTER_VOLUME_MAX = 1.5;

export interface Preferences {
  clickSound: ClickSound;
  /** 0..MASTER_VOLUME_MAX. Scales every click and the completion chime. */
  masterVolume: number;
  /** 0..1 per click level. 0 silences that level (e.g. subdivisions off). */
  accentVolume: number;
  beatVolume: number;
  subVolume: number;
  /** Color the R/L sticking letters in notation. */
  stickingColors: boolean;
  /** Flash the notation card on each bar's downbeat. */
  downbeatFlash: boolean;
  /** Hold a screen wake lock while the metronome is playing. */
  keepAwake: boolean;
}

export const DEFAULT_PREFERENCES: Preferences = {
  clickSound: 'classic',
  masterVolume: 1,
  accentVolume: 1,
  beatVolume: 1,
  subVolume: 1,
  stickingColors: true,
  downbeatFlash: false,
  keepAwake: true,
};

const STORAGE_KEY = 'metronome-preferences';
const SOUNDS = new Set(CLICK_SOUNDS.map((s) => s.value));

function clamp(n: unknown, max: number, fallback: number): number {
  return typeof n === 'number' && Number.isFinite(n)
    ? Math.min(max, Math.max(0, n))
    : fallback;
}

/** Parse a stored blob, keeping only valid fields (unknown/garbage → default). */
export function parsePreferences(raw: string | null): Preferences {
  const d = DEFAULT_PREFERENCES;
  let o: Record<string, unknown> = {};
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === 'object')
      o = parsed as Record<string, unknown>;
  } catch {
    /* corrupt — fall back to defaults */
  }
  const bool = (v: unknown, f: boolean) => (typeof v === 'boolean' ? v : f);
  return {
    clickSound: SOUNDS.has(o.clickSound as ClickSound)
      ? (o.clickSound as ClickSound)
      : d.clickSound,
    masterVolume: clamp(o.masterVolume, MASTER_VOLUME_MAX, d.masterVolume),
    accentVolume: clamp(o.accentVolume, 1, d.accentVolume),
    beatVolume: clamp(o.beatVolume, 1, d.beatVolume),
    subVolume: clamp(o.subVolume, 1, d.subVolume),
    stickingColors: bool(o.stickingColors, d.stickingColors),
    downbeatFlash: bool(o.downbeatFlash, d.downbeatFlash),
    keepAwake: bool(o.keepAwake, d.keepAwake),
  };
}

interface PreferencesState extends Preferences {
  setPreference: <K extends keyof Preferences>(
    key: K,
    value: Preferences[K],
  ) => void;
}

function applyDisplayClasses(p: Preferences): void {
  document.documentElement.classList.toggle(
    'sticking-colors',
    p.stickingColors,
  );
}

export const usePreferences = create<PreferencesState>((set, get) => ({
  ...parsePreferences(readLocal(STORAGE_KEY)),
  setPreference: (key, value) => {
    set({ [key]: value } as Pick<Preferences, typeof key>);
    const { setPreference: _omit, ...prefs } = get();
    void _omit;
    writeLocal(STORAGE_KEY, JSON.stringify(prefs));
    applyDisplayClasses(prefs);
  },
}));

/** Apply display preferences that live as <html> classes. Call once at startup. */
export function initPreferences(): void {
  applyDisplayClasses(usePreferences.getState());
}
