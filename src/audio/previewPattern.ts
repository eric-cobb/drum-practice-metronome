// Turns an exercise into a timed list of drum strokes for the preview player
// (preview.ts). Pure, so the rhythm itself is unit-tested without audio.

import { getBeatGrouping, subdivisionsPerPulse } from '../meter';
import type { Exercise, Sticking, Voice } from '../types';

/** Stroke loudness, 0..1. The gap between accents and taps is what makes a
 *  rudiment recognizable, so it's wide on purpose. */
export const VELOCITY = {
  accent: 1,
  normal: 0.5,
  ghost: 0.2,
  grace: 0.22,
} as const;

/** Time between grace notes, and between the last one and the main note. */
const FLAM_SPACING_SEC = 0.03;
const DRAG_SPACING_SEC = 0.045;
const GRACE_COUNT = { flam: 1, drag: 2, ruff: 3 } as const;
/** A buzz (press) stroke: fast bounces that die away after the main hit. */
const BUZZ_SPACING_SEC = 0.026;
const BUZZ_BOUNCES = 6;

export interface DrumStroke {
  /** Seconds from the first downbeat. A grace note before it is negative. */
  time: number;
  voice: Voice;
  velocity: number;
  hand?: Sticking;
  /** When a later hi-hat stroke closes this open hi-hat. */
  chokeAt?: number;
}

export interface PreviewPlan {
  strokes: DrumStroke[];
  /** Every written position, rests included, for the notation highlight. */
  notes: { time: number; barIndex: number; noteIndex: number }[];
  /** Felt pulses, for the quiet reference click. */
  beats: { time: number; downbeat: boolean }[];
  /** Length in seconds, ending on the bar line. */
  duration: number;
}

const other = (hand?: Sticking): Sticking | undefined =>
  hand === undefined ? undefined : hand === 'R' ? 'L' : 'R';

export function buildPreviewPlan(
  exercise: Pick<Exercise, 'pattern' | 'timeSignature' | 'subdivision'>,
  bpm: number,
  reps = 1,
): PreviewPlan {
  const { timeSignature, subdivision, pattern } = exercise;
  const { pulsesPerBar, isCompound } = getBeatGrouping(timeSignature);
  const perPulse = subdivisionsPerPulse(
    subdivision,
    isCompound,
    timeSignature.denominator,
  );
  const pulse = 60 / bpm;
  const step = pulse / perPulse;
  const barLength = pulse * pulsesPerBar;

  const plan: PreviewPlan = {
    strokes: [],
    notes: [],
    beats: [],
    duration: barLength * pattern.length * reps,
  };

  for (let bar = 0; bar < pattern.length * reps; bar++) {
    const barStart = bar * barLength;
    const barIndex = bar % pattern.length;
    for (let p = 0; p < pulsesPerBar; p++) {
      plan.beats.push({ time: barStart + p * pulse, downbeat: p === 0 });
    }
    pattern[barIndex].forEach((event, noteIndex) => {
      const time = barStart + noteIndex * step;
      plan.notes.push({ time, barIndex, noteIndex });
      if (event === 'rest') return;

      const velocity = event.accent
        ? VELOCITY.accent
        : event.ghost
          ? VELOCITY.ghost
          : VELOCITY.normal;
      const hand = event.sticking;
      for (const voice of event.voices) {
        plan.strokes.push({ time, voice, velocity, hand });
      }

      // Ornaments belong to the drum being struck by the hand, never the kick.
      const voice = event.voices.find(
        (v) => v !== 'kick' && v !== 'hihat-foot',
      );
      if (!event.ornament || !voice) return;
      if (event.ornament === 'buzz') {
        const spacing = Math.min(BUZZ_SPACING_SEC, step / (BUZZ_BOUNCES + 1));
        for (let i = 1; i <= BUZZ_BOUNCES; i++) {
          plan.strokes.push({
            time: time + i * spacing,
            voice,
            velocity: velocity * 0.6 * 0.75 ** i,
            hand,
          });
        }
        return;
      }
      // Played by the other hand, as many as the notation shows. They squeeze up at fast tempos so they never reach the note before.
      const count = GRACE_COUNT[event.ornament];
      const spacing = Math.min(
        count === 1 ? FLAM_SPACING_SEC : DRAG_SPACING_SEC,
        (step * 0.6) / count,
      );
      for (let i = count; i >= 1; i--) {
        plan.strokes.push({
          time: time - i * spacing,
          voice,
          velocity: Math.min(VELOCITY.grace, velocity),
          hand: other(hand),
        });
      }
    });
  }

  plan.strokes.sort((a, b) => a.time - b.time);

  // Closing the hi-hat (stick or foot) cuts off an open one.
  let open: DrumStroke | null = null;
  for (const s of plan.strokes) {
    if (!s.voice.startsWith('hihat')) continue;
    if (open && s.time > open.time) {
      open.chokeAt = s.time;
      open = null;
    }
    if (s.voice === 'hihat-open') open = s;
  }
  return plan;
}

/** How many times to play the pattern: enough to fill about five seconds, so a
 *  short rudiment settles into its rhythm and a long exercise plays once. */
export function previewReps(repSeconds: number): number {
  return Math.min(8, Math.max(1, Math.ceil(5 / repSeconds)));
}
