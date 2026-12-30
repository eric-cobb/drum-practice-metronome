// Recorded drum hits for the preview: fetched and decoded per voice, the first
// time an exercise needs that voice. See src/assets/drums/README.md for where
// they come from. Within a voice the files run softest to hardest, start
// exactly on the attack and are leveled to equal loudness, so the caller's gain
// alone decides how loud a stroke is and the recording decides its tone.

import type { Sticking, Voice } from '../types';

const FILES = import.meta.glob<string>('../assets/drums/*.flac', {
  eager: true,
  query: '?url',
  import: 'default',
});

interface SampleSpec {
  /** File name prefix in assets/drums. */
  file: string;
  /** Mix level against the snare. */
  gain: number;
  /** Playback speed, for a drum tuned from its neighbor's recording. */
  rate?: number;
}

/** The left hand has its own snare recordings, struck slightly off-center. */
export type SampleKey = Voice | 'snare-left';

const SPECS: Record<SampleKey, SampleSpec> = {
  snare: { file: 'snare-r', gain: 1 },
  'snare-left': { file: 'snare-l', gain: 1 },
  kick: { file: 'kick', gain: 0.85 },
  'hihat-closed': { file: 'hihat-closed', gain: 0.45 },
  'hihat-open': { file: 'hihat-open', gain: 0.45 },
  'hihat-foot': { file: 'hihat-foot', gain: 0.3 },
  ride: { file: 'ride', gain: 0.5 },
  'ride-bell': { file: 'ride-bell', gain: 0.45 },
  crash: { file: 'crash', gain: 0.7 },
  'tom-high': { file: 'tom-high', gain: 0.9 },
  'tom-mid': { file: 'tom-high', gain: 0.9, rate: 0.84 },
  'tom-low': { file: 'tom-low', gain: 0.9 },
};

/** A slow connection falls back to the synthesized kit instead of leaving the
 *  button silent. The files keep loading for the next press. */
const LOAD_TIMEOUT_MS = 4000;

const loading = new Map<string, Promise<void>>();
const ready = new Map<string, AudioBuffer[]>();

/** File URLs for a prefix, softest first. */
export function sampleUrls(file: string): string[] {
  return Object.keys(FILES)
    .filter((path) => /\/([a-z-]+)-\d+\.flac$/.exec(path)?.[1] === file)
    .sort()
    .map((path) => FILES[path]);
}

export function sampleKey(voice: Voice, hand?: Sticking): SampleKey {
  return voice === 'snare' && hand === 'L' ? 'snare-left' : voice;
}

export function sampleSpec(key: SampleKey): SampleSpec {
  return SPECS[key];
}

function loadFile(ctx: BaseAudioContext, file: string): Promise<void> {
  let p = loading.get(file);
  if (!p) {
    p = Promise.all(
      sampleUrls(file).map(async (url) => {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`${url}: ${res.status}`);
        return ctx.decodeAudioData(await res.arrayBuffer());
      }),
    )
      .then((buffers) => {
        ready.set(file, buffers);
      })
      .catch(() => {
        // Offline before the first download, most likely: retry next time.
        loading.delete(file);
      });
    loading.set(file, p);
  }
  return p;
}

/** Get the recordings for these voices ready. Never rejects: a voice that
 *  can't be loaded plays synthesized. */
export async function loadSamples(
  ctx: BaseAudioContext,
  keys: Iterable<SampleKey>,
): Promise<void> {
  const files = new Set([...keys].map((k) => SPECS[k].file));
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    Promise.all([...files].map((f) => loadFile(ctx, f))),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, LOAD_TIMEOUT_MS);
    }),
  ]);
  clearTimeout(timer);
}

export function samplesFor(key: SampleKey): AudioBuffer[] | undefined {
  return ready.get(SPECS[key].file);
}

/** Which of `count` recordings (softest first) to use for a velocity. `turn`
 *  counts strokes on the voice: odd ones take the neighboring recording, so
 *  repeated taps never use the same one twice in a row. */
export function pickLayer(
  count: number,
  velocity: number,
  turn: number,
): number {
  const i = Math.round(Math.min(1, Math.max(0, velocity)) * (count - 1));
  if (turn % 2 === 0 || count < 2) return i;
  return i > 0 ? i - 1 : 1;
}
