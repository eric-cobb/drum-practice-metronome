// Run a latency calibration pass (SPEC §14): play a steady quarter-note click,
// collect every kit hit on the AudioContext clock (uncorrected), then hand the
// two timelines to computeCalibration. Independent of the main scheduler — it
// refuses to run while the metronome is playing.

import { getAudioContext } from '../audio/scheduler';
import { playClick } from '../audio/sounds';
import { useMetronomeStore } from '../state/metronome';
import { perfToAudioTime } from './clock';
import { onMidiHit } from './midiInput';
import {
  CALIBRATION_BPM,
  CALIBRATION_CLICKS,
  computeCalibration,
  type CalibrationResult,
} from './calibration';

export interface CalibrationRun {
  done: Promise<CalibrationResult | null>;
  cancel: () => void;
}

/** Start a calibration pass. Call from a user gesture (it resumes audio).
 *  `onClick(i)` reports the click currently sounding, for a progress display.
 *  Resolves null when cancelled. */
export function startCalibration(onClick: (index: number, total: number) => void): CalibrationRun {
  if (useMetronomeStore.getState().isPlaying) {
    return { done: Promise.resolve(null), cancel: () => {} };
  }
  const ctx = getAudioContext();
  void ctx.resume();
  const beat = 60 / CALIBRATION_BPM;
  const t0 = ctx.currentTime + 0.4;
  const clicks = Array.from({ length: CALIBRATION_CLICKS }, (_, i) => t0 + i * beat);
  // Route through one gain node so cancel can silence what's already scheduled.
  const bus = ctx.createGain();
  bus.connect(ctx.destination);
  clicks.forEach((t, i) => playClick(ctx, t, i % 4 === 0 ? 'accent' : 'beat', undefined, bus));

  const hits: number[] = [];
  const unsubscribe = onMidiHit((h) => hits.push(perfToAudioTime(ctx, h.perfMs)));

  let resolve: (r: CalibrationResult | null) => void = () => {};
  const done = new Promise<CalibrationResult | null>((r) => (resolve = r));
  const endAt = clicks[clicks.length - 1] + beat * 0.75;
  const timer = window.setInterval(() => {
    const now = ctx.currentTime;
    const idx = Math.min(CALIBRATION_CLICKS - 1, Math.max(0, Math.floor((now - t0) / beat)));
    onClick(idx, CALIBRATION_CLICKS);
    if (now >= endAt) {
      finish();
      resolve(computeCalibration(clicks, hits, beat));
    }
  }, 50);

  function finish(): void {
    window.clearInterval(timer);
    unsubscribe();
    bus.disconnect();
  }

  return {
    done,
    cancel: () => {
      finish();
      resolve(null);
    },
  };
}
