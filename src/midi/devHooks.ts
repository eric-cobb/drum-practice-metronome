// Dev-only: expose MIDI simulation on `window.__itp` so a kit can be faked from
// the console or browser automation (no device in CI or the preview pane).
// Imported only under import.meta.env.DEV, so production bundles drop it.

import { injectMidiHit } from './midiInput';
import { useMidiStore } from '../state/midi';
import { audioToPerfTime } from './clock';
import { getAudioContext, onGridTick } from '../audio/scheduler';

declare global {
  interface Window {
    __itp?: Record<string, unknown>;
  }
}

/** Simulate a kit: `hit(38, 100)` now, or at an exact AudioContext time. */
function hit(note: number, velocity = 100, atAudioTime?: number): void {
  const perfMs =
    atAudioTime === undefined ? performance.now() : audioToPerfTime(getAudioContext(), atAudioTime);
  injectMidiHit({ note, velocity, channel: 10, perfMs, inputId: 'sim' });
}

/** Pretend a kit is connected so the Settings UI can be exercised. */
function fakeConnect(latencyMs = 0): void {
  useMidiStore.getState().setLatency(latencyMs, false);
  useMidiStore.setState({
    status: 'ready',
    inputs: [{ id: 'sim', name: 'Simulated kit', manufacturer: 'dev' }],
  });
}

/** Simulated drummer: plays `note` on every grid slot, `offsetMs` late (− =
 *  early) with ±`jitterMs` random spread, skipping every `missEvery`-th slot.
 *  Returns a stop function. */
function autoPlay(opts: { note?: number; offsetMs?: number; jitterMs?: number; missEvery?: number } = {}): () => void {
  const { note = 38, offsetMs = 0, jitterMs = 0, missEvery = 0 } = opts;
  let n = 0;
  return onGridTick((tick) => {
    n += 1;
    if (missEvery > 0 && n % missEvery === 0) return;
    const jitter = (Math.random() * 2 - 1) * jitterMs;
    hit(note, 90, tick.time + (offsetMs + jitter) / 1000);
  });
}

window.__itp = { ...(window.__itp ?? {}), hit, fakeConnect, getAudioContext, autoPlay };
