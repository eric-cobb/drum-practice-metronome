// Drum voices for the exercise preview. playDrum uses the recorded kit
// (drumSamples.ts) when its files are loaded, and otherwise the synthesized
// recipes below, e.g. offline before the first download.

import type { DrumStroke } from './previewPattern';
import { pickLayer, sampleKey, samplesFor, sampleSpec } from './drumSamples';
import { noiseBuffer } from './sounds';

/** Noise through a filter with a percussive decay: snare wires, cymbals. */
function noise(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t: number,
  o: {
    filter: BiquadFilterType;
    freq: number;
    peak: number;
    decay: number;
    q?: number;
  },
): void {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx);
  src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = o.filter;
  f.frequency.value = o.freq;
  f.Q.value = o.q ?? 0.7;
  src.connect(f).connect(decayGain(ctx, dest, t, o.peak, o.decay));
  // Random offset: identical noise on every stroke sounds like a machine gun.
  src.start(t, Math.random() * 0.9);
  src.stop(t + o.decay);
}

/** A pitched drum head: a sine that drops in pitch as it decays. */
function head(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t: number,
  o: {
    from: number;
    to: number;
    peak: number;
    decay: number;
    type?: OscillatorType;
  },
): void {
  const osc = ctx.createOscillator();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.from, t);
  osc.frequency.exponentialRampToValueAtTime(o.to, t + Math.min(0.06, o.decay));
  osc.connect(decayGain(ctx, dest, t, o.peak, o.decay));
  osc.start(t);
  osc.stop(t + o.decay);
}

function decayGain(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t: number,
  peak: number,
  decay: number,
): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(Math.max(peak, 0.0002), t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  g.connect(dest);
  return g;
}

/** Schedule one stroke at AudioContext time `t`. `chokeTime` cuts off an open
 *  hi-hat, also in AudioContext time. `turn` counts the strokes on this voice
 *  and hand, to vary the recording. */
export function playDrum(
  ctx: BaseAudioContext,
  dest: AudioNode,
  stroke: DrumStroke,
  t: number,
  chokeTime?: number,
  turn = 0,
): void {
  const key = sampleKey(stroke.voice, stroke.hand);
  const buffers = samplesFor(key);
  if (!buffers) {
    playSynth(ctx, dest, stroke, t, chokeTime);
    return;
  }
  const { gain, rate } = sampleSpec(key);
  const src = ctx.createBufferSource();
  src.buffer = buffers[pickLayer(buffers.length, stroke.velocity, turn)];
  if (rate) src.playbackRate.value = rate;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain * stroke.velocity ** 1.5, t);
  if (chokeTime !== undefined) g.gain.setTargetAtTime(0, chokeTime, 0.012);
  src.connect(g).connect(dest);
  src.start(t);
}

function playSynth(
  ctx: BaseAudioContext,
  dest: AudioNode,
  stroke: DrumStroke,
  t: number,
  chokeTime?: number,
): void {
  const v = stroke.velocity;
  // The two hands never sound identical: the left is a touch lighter and lower.
  const left = stroke.hand === 'L';
  const level = v ** 1.3 * (left ? 0.94 : 1);
  const pitch = left ? 0.985 : 1;

  switch (stroke.voice) {
    case 'snare':
      head(ctx, dest, t, {
        from: 290 * pitch,
        to: 185 * pitch,
        peak: 0.5 * level,
        decay: 0.11,
      });
      head(ctx, dest, t, {
        from: 430 * pitch,
        to: 335 * pitch,
        peak: 0.22 * level,
        decay: 0.06,
      });
      // Harder strokes are brighter and ring longer, not just louder.
      noise(ctx, dest, t, {
        filter: 'highpass',
        freq: 1500,
        peak: 0.42 * level,
        decay: 0.09 + 0.1 * v,
      });
      noise(ctx, dest, t, {
        filter: 'bandpass',
        freq: 3000 + 2600 * v,
        peak: 0.5 * level,
        decay: 0.025,
      });
      break;
    case 'kick':
      head(ctx, dest, t, {
        from: 130,
        to: 50,
        peak: 0.95 * level,
        decay: 0.28,
      });
      noise(ctx, dest, t, {
        filter: 'lowpass',
        freq: 1800,
        peak: 0.25 * level,
        decay: 0.015,
      });
      break;
    case 'tom-high':
    case 'tom-mid':
    case 'tom-low': {
      const f = { 'tom-high': 200, 'tom-mid': 145, 'tom-low': 98 }[
        stroke.voice
      ];
      head(ctx, dest, t, {
        from: f * 1.5,
        to: f,
        peak: 0.75 * level,
        decay: 0.38,
      });
      noise(ctx, dest, t, {
        filter: 'bandpass',
        freq: 2200,
        peak: 0.2 * level,
        decay: 0.03,
      });
      break;
    }
    case 'hihat-closed':
      noise(ctx, dest, t, {
        filter: 'highpass',
        freq: 7500,
        peak: 0.3 * level,
        decay: 0.05,
      });
      break;
    case 'hihat-foot':
      noise(ctx, dest, t, {
        filter: 'highpass',
        freq: 5500,
        peak: 0.2 * level,
        decay: 0.07,
      });
      break;
    case 'hihat-open': {
      const decay = Math.min(
        0.5,
        chokeTime === undefined ? 0.5 : chokeTime - t,
      );
      noise(ctx, dest, t, {
        filter: 'highpass',
        freq: 7000,
        peak: 0.28 * level,
        decay,
      });
      break;
    }
    case 'ride':
      noise(ctx, dest, t, {
        filter: 'highpass',
        freq: 6500,
        peak: 0.13 * level,
        decay: 0.6,
      });
      head(ctx, dest, t, {
        from: 3300,
        to: 3290,
        peak: 0.07 * level,
        decay: 0.3,
        type: 'triangle',
      });
      break;
    case 'ride-bell':
      head(ctx, dest, t, {
        from: 1050,
        to: 1045,
        peak: 0.18 * level,
        decay: 0.6,
        type: 'triangle',
      });
      head(ctx, dest, t, {
        from: 2790,
        to: 2780,
        peak: 0.12 * level,
        decay: 0.4,
        type: 'triangle',
      });
      break;
    case 'crash':
      noise(ctx, dest, t, {
        filter: 'highpass',
        freq: 4200,
        peak: 0.32 * level,
        decay: 1.3,
      });
      break;
  }
}
