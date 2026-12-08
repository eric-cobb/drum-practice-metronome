// MIDI timestamps → AudioContext time (ARCHITECTURE §MIDI clock sync).
//
// Web MIDI stamps each message with a DOMHighResTimeStamp (the performance.now()
// clock, ms). The scheduler places clicks on the AudioContext clock (s). To
// compare a hit with the click it belongs to, both must be on one clock.
// `getOutputTimestamp()` returns a simultaneous pair of readings of the two
// clocks, which gives the offset between them; we re-read it per conversion
// because the clocks drift slowly relative to each other.
//
// What the drummer aligns to is the click as HEARD, which is later than its
// scheduled time by the output latency. That (plus the kit's own trigger
// latency) is measured end-to-end by calibration and subtracted as one number,
// `latencyMs`, rather than trusting `outputLatency` (unreliable on Bluetooth).

/** Convert a performance.now()-domain timestamp (ms) to AudioContext seconds. */
export function perfToAudioTime(ctx: AudioContext, perfMs: number): number {
  const ts =
    typeof ctx.getOutputTimestamp === 'function' ? ctx.getOutputTimestamp() : null;
  if (ts && ts.contextTime !== undefined && ts.performanceTime !== undefined && ts.performanceTime > 0) {
    return ts.contextTime + (perfMs - ts.performanceTime) / 1000;
  }
  // Fallback (context not yet producing output): anchor on currentTime/now.
  return ctx.currentTime + (perfMs - performance.now()) / 1000;
}

/** Inverse of perfToAudioTime (used to simulate a kit in dev/tests). */
export function audioToPerfTime(ctx: AudioContext, audioTime: number): number {
  const ts =
    typeof ctx.getOutputTimestamp === 'function' ? ctx.getOutputTimestamp() : null;
  if (ts && ts.contextTime !== undefined && ts.performanceTime !== undefined && ts.performanceTime > 0) {
    return ts.performanceTime + (audioTime - ts.contextTime) * 1000;
  }
  return performance.now() + (audioTime - ctx.currentTime) * 1000;
}

/** The corrected time a hit actually landed, in AudioContext seconds: the
 *  converted MIDI stamp minus the calibrated end-to-end latency. */
export function hitAudioTime(ctx: AudioContext, perfMs: number, latencyMs: number): number {
  return perfToAudioTime(ctx, perfMs) - latencyMs / 1000;
}
