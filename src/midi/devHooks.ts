// Dev-only: expose MIDI simulation on `window.__itp` so a kit can be faked from
// the console or browser automation (no device in CI or the preview pane).
// Imported only under import.meta.env.DEV, so production bundles drop it.

import { injectMidiHit } from './midiInput';
import { useMidiStore } from '../state/midi';
import { getAudioContext } from '../audio/scheduler';

declare global {
  interface Window {
    __itp?: Record<string, unknown>;
  }
}

/** Simulate a kit: `hit(38, 100)` now, or at an exact AudioContext time. */
function hit(note: number, velocity = 100, atAudioTime?: number): void {
  let perfMs = performance.now();
  if (atAudioTime !== undefined) {
    const ctx = getAudioContext();
    perfMs += (atAudioTime - ctx.currentTime) * 1000;
  }
  injectMidiHit({ note, velocity, channel: 10, perfMs, inputId: 'sim' });
}

/** Pretend a kit is connected so the Settings UI can be exercised. */
function fakeConnect(): void {
  useMidiStore.setState({
    status: 'ready',
    inputs: [{ id: 'sim', name: 'Simulated kit', manufacturer: 'dev' }],
  });
}

window.__itp = { ...(window.__itp ?? {}), hit, fakeConnect, getAudioContext };
