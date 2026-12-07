// MIDI note → drum voice mapping (SPEC §14). Starts from the General MIDI
// percussion map plus the extra notes common e-kits send for rims and edges
// (Roland/Alesis/Yamaha all follow roughly this layout). Users override any
// note with the pad-learn flow; overrides win over the defaults.

import type { Voice } from '../types';

/** General MIDI percussion (channel 10) notes plus common e-kit extras. */
export const DEFAULT_DRUM_MAP: Readonly<Record<number, Voice>> = {
  35: 'kick', // acoustic bass drum
  36: 'kick', // bass drum 1
  37: 'snare', // side stick / cross-stick
  38: 'snare', // acoustic snare (head)
  40: 'snare', // electric snare (Roland: snare rim)
  22: 'hihat-closed', // Roland: hi-hat edge (closed)
  42: 'hihat-closed',
  44: 'hihat-foot', // pedal hi-hat
  26: 'hihat-open', // Roland: hi-hat edge (open)
  46: 'hihat-open',
  51: 'ride', // ride cymbal 1
  59: 'ride', // ride cymbal 2 (Roland: ride edge)
  53: 'ride-bell',
  49: 'crash', // crash 1
  55: 'crash', // splash (Roland: crash 1 edge)
  57: 'crash', // crash 2
  52: 'crash', // china (Roland: crash 2 edge)
  48: 'tom-high', // hi-mid tom (Roland: tom 1 head)
  50: 'tom-high', // high tom (Roland: tom 1 rim)
  45: 'tom-mid', // low tom (Roland: tom 2 head)
  47: 'tom-mid', // low-mid tom (Roland: tom 2 rim)
  43: 'tom-low', // high floor tom (Roland: tom 3 head)
  58: 'tom-low', // vibraslap (Roland: tom 3 rim)
  41: 'tom-low', // low floor tom
};

/** Pads listed in the learn flow, in kit order. */
export const LEARNABLE_VOICES: { voice: Voice; label: string }[] = [
  { voice: 'snare', label: 'Snare' },
  { voice: 'kick', label: 'Kick' },
  { voice: 'hihat-closed', label: 'Hi-hat (closed)' },
  { voice: 'hihat-open', label: 'Hi-hat (open)' },
  { voice: 'hihat-foot', label: 'Hi-hat pedal' },
  { voice: 'tom-high', label: 'High tom' },
  { voice: 'tom-mid', label: 'Mid tom' },
  { voice: 'tom-low', label: 'Floor tom' },
  { voice: 'ride', label: 'Ride' },
  { voice: 'ride-bell', label: 'Ride bell' },
  { voice: 'crash', label: 'Crash' },
];

/** Overrides: a voice, or null to ignore a note the defaults would map. */
export type DrumMapOverrides = Record<number, Voice | null>;

/** Resolve a note number to a voice: overrides first, then the defaults.
 *  Returns null for an unmapped (or explicitly ignored) note. */
export function voiceForNote(note: number, overrides: DrumMapOverrides): Voice | null {
  if (Object.prototype.hasOwnProperty.call(overrides, note)) return overrides[note] ?? null;
  return DEFAULT_DRUM_MAP[note] ?? null;
}

/** Every note that currently resolves to `voice`, sorted. */
export function notesForVoice(voice: Voice, overrides: DrumMapOverrides): number[] {
  const notes = new Set<number>();
  for (const [n, v] of Object.entries(DEFAULT_DRUM_MAP)) {
    if (v === voice) notes.add(Number(n));
  }
  for (const [n, v] of Object.entries(overrides)) {
    if (v === voice) notes.add(Number(n));
    else notes.delete(Number(n));
  }
  return [...notes].sort((a, b) => a - b);
}

/** Voice families: hits that count as the "same drum" when scoring. An e-kit's
 *  hi-hat sends open/closed by pedal position, which a sticking exercise
 *  doesn't care about; the ride bell is still the ride. */
const FAMILY: Record<Voice, string> = {
  snare: 'snare',
  kick: 'kick',
  'hihat-closed': 'hihat',
  'hihat-open': 'hihat',
  'hihat-foot': 'hihat-foot',
  ride: 'ride',
  'ride-bell': 'ride',
  crash: 'crash',
  'tom-high': 'tom-high',
  'tom-mid': 'tom-mid',
  'tom-low': 'tom-low',
};

export function voiceFamily(voice: Voice): string {
  return FAMILY[voice];
}
