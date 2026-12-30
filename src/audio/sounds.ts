// Synthesized click sounds. No samples in v1 (see ARCHITECTURE.md).
//
// Pure synthesis given an AudioContext and a sample-accurate start time.
// The scheduler owns the AudioContext and the timing; this module only
// knows how to make a single click happen at a precise moment.

import { usePreferences, type ClickSound } from '../state/preferences';

export type ClickType = 'accent' | 'beat' | 'sub';

interface ClickSpec {
  /** Oscillator frequency in Hz. */
  freq: number;
  /** Peak gain (0..1). */
  gain: number;
}

const CLICKS: Record<ClickType, ClickSpec> = {
  accent: { freq: 1500, gain: 0.4 }, // beat 1 / accented beats: louder + higher
  beat: { freq: 1000, gain: 0.25 }, // normal main beat
  sub: { freq: 800, gain: 0.15 }, // subdivision click: lower + quieter
};

/** Pitch ratio per level for the voices that keep one timbre and shift pitch
 *  (woodblock, stick, cowbell, beep): the accent sits highest. */
const PITCH: Record<ClickType, number> = { accent: 1, beat: 0.84, sub: 0.72 };

/** The final peak gain for a click: the level's base gain × its per-level
 *  volume × master volume (Settings → Sound). */
export function clickGain(type: ClickType): number {
  const p = usePreferences.getState();
  const level =
    type === 'accent' ? p.accentVolume : type === 'beat' ? p.beatVolume : p.subVolume;
  return CLICKS[type].gain * level * p.masterVolume;
}

/** A gain envelope node: instant attack to `peak`, exponential decay over
 *  `decay` seconds. Connected to the destination. */
function envelope(
  ctx: AudioContext,
  time: number,
  peak: number,
  decay: number,
  dest: AudioNode = ctx.destination,
): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(peak, time);
  g.gain.exponentialRampToValueAtTime(0.0001, time + decay);
  g.connect(dest);
  return g;
}

function osc(
  ctx: AudioContext,
  type: OscillatorType,
  freq: number,
  dest: AudioNode,
  time: number,
  dur: number,
): void {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  o.connect(dest);
  o.start(time);
  o.stop(time + dur);
}

/** One shared second of white noise per context (the stick voice's attack, and
 *  the preview's snare and cymbals in drumKit.ts). */
const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();
export function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  let buf = noiseBuffers.get(ctx);
  if (!buf) {
    buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noiseBuffers.set(ctx, buf);
  }
  return buf;
}

/** Voice recipes. Each gets the peak gain and pitch ratio for its level. Peak
 *  gains are tuned so every voice sits at roughly the classic click's loudness. */
const VOICES: Record<
  ClickSound,
  (ctx: AudioContext, time: number, type: ClickType, peak: number, dest: AudioNode) => void
> = {
  // The original sharp square-wave click.
  classic: (ctx, time, type, peak, dest) => {
    const g = envelope(ctx, time, peak, 0.04, dest);
    osc(ctx, 'square', CLICKS[type].freq, g, time, 0.05);
  },
  // Hollow, woody knock: a sine fundamental plus an inharmonic overtone, short
  // decay. Rounder than the square wave, and it sits above a snare well.
  woodblock: (ctx, time, type, peak, dest) => {
    const f = 1100 * PITCH[type];
    const g = envelope(ctx, time, peak * 1.6, 0.07, dest);
    osc(ctx, 'sine', f, g, time, 0.08);
    const g2 = envelope(ctx, time, peak * 0.6, 0.03, dest);
    osc(ctx, 'sine', f * 2.76, g2, time, 0.04);
  },
  // Stick-on-rim tick: band-passed noise burst with a faint pitched body.
  stick: (ctx, time, type, peak, dest) => {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 3800 * PITCH[type];
    bp.Q.value = 1.2;
    const g = envelope(ctx, time, peak * 3, 0.025, dest);
    src.connect(bp).connect(g);
    src.start(time);
    src.stop(time + 0.04);
    const body = envelope(ctx, time, peak * 0.5, 0.02, dest);
    osc(ctx, 'triangle', 1800 * PITCH[type], body, time, 0.03);
  },
  // Two detuned squares through a band-pass, the classic drum-machine cowbell.
  cowbell: (ctx, time, type, peak, dest) => {
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2600 * PITCH[type];
    bp.Q.value = 0.9;
    const g = envelope(ctx, time, peak * 1.4, type === 'sub' ? 0.09 : 0.18, dest);
    bp.connect(g);
    osc(ctx, 'square', 562 * PITCH[type], bp, time, 0.2);
    osc(ctx, 'square', 845 * PITCH[type], bp, time, 0.2);
  },
  // Soft electronic beep: pure sine, slightly longer.
  beep: (ctx, time, type, peak, dest) => {
    const g = envelope(ctx, time, peak * 1.5, 0.08, dest);
    osc(ctx, 'sine', 1320 * PITCH[type], g, time, 0.09);
  },
};

/**
 * Schedule a single click at `time` (an AudioContext.currentTime value), in the
 * voice and at the volume chosen in Settings → Sound. A level at 0 volume is
 * skipped entirely (e.g. subdivisions turned off).
 */
export function playClick(
  ctx: AudioContext,
  time: number,
  type: ClickType,
  sound: ClickSound = usePreferences.getState().clickSound,
  dest: AudioNode = ctx.destination,
): void {
  const peak = clickGain(type);
  if (peak <= 0.0001) return;
  VOICES[sound](ctx, time, type, peak, dest);
}

// Ascending A-major triad (A5 / C#6 / E6) — a brief, pleasant chime that's
// clearly distinct from the clicks, played when a rep target is reached.
const COMPLETION_NOTES = [880, 1108.73, 1318.51];
const COMPLETION_STEP_SEC = 0.13; // spacing between notes
const COMPLETION_NOTE_SEC = 0.32; // ring-out per note

/**
 * Schedule a short completion chime starting at `time`. Uses a softer triangle
 * tone with a gentle decay, unlike the percussive square-wave clicks.
 */
export function playCompletion(ctx: AudioContext, time: number): void {
  const master = usePreferences.getState().masterVolume;
  if (master <= 0) return;
  COMPLETION_NOTES.forEach((freq, i) => {
    const start = time + i * COMPLETION_STEP_SEC;
    const osc = ctx.createOscillator();
    const gainNode = ctx.createGain();
    osc.connect(gainNode).connect(ctx.destination);

    osc.type = 'triangle';
    osc.frequency.value = freq;

    gainNode.gain.setValueAtTime(0.0001, start);
    gainNode.gain.exponentialRampToValueAtTime(0.3 * master, start + 0.01);
    gainNode.gain.exponentialRampToValueAtTime(
      0.0001,
      start + COMPLETION_NOTE_SEC,
    );

    osc.start(start);
    osc.stop(start + COMPLETION_NOTE_SEC);
  });
}
