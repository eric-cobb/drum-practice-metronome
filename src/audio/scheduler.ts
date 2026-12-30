// Lookahead scheduler — the core timing engine. READ ARCHITECTURE.md.
//
// Browser timers drift and stall when backgrounded, so we never rely on them
// for *when* a click sounds. Instead a 25ms JS loop schedules clicks up to
// ~100ms ahead against the sample-accurate AudioContext hardware clock.
//
// The metronome counts *felt pulses* (see meter.ts): in simple meter a pulse
// is one base note unit; in compound meter (6/8, 9/8, 12/8) a pulse is a
// dotted quarter, so 6/8 is felt in 2. BPM is the pulse rate.
//
// Playback has two phases (Phase 5): an optional *lead-in* — a run of
// quarter-note count clicks used for pre-roll (SPEC §1) and the count-in
// between exercises (SPEC §7) — followed by the *main* exercise. Reps don't
// advance during the lead-in.
//
// Position/rep math lives in position.ts (pure, unit-tested); this module owns
// the AudioContext, the timer, and the bridge to the store. Data flow is
// one-directional: scheduler -> store. The store holds plain state; this module
// reads config from it each tick (so live BPM/time-sig/rep changes take effect
// going forward) and writes position/rep back at *play time* (never on the 25ms
// loop) so React visuals stay decoupled. The per-subdivision note highlight is
// pushed through a lightweight event (DOM-toggled by the notation) rather than
// the store, to avoid a React re-render on every sixteenth.

import { useMetronomeStore } from '../state/metronome';
import { appTempo } from '../state/appTempo';
import { playClick, playCompletion } from './sounds';
import { getBeatGrouping, subdivisionsPerPulse } from '../meter';
import {
  scheduledMuted,
  stepRandomDropout,
  RANDOM_DROPOUT_INITIAL,
  type RandomDropoutState,
} from './dropout';
import {
  ladderAt,
  ladderClick,
  ladderNoteAt,
  ladderPlan,
  ladderTicksPerPulse,
  type LadderPlan,
} from './ladder';
import type { LadderRung, Subdivision } from '../types';
import { rampSteps, rampBpmForSteps, rampReachedEnd } from './ramp';
import {
  advancePosition,
  currentRep,
  INITIAL_POSITION,
  isDownbeat,
  isMainBeat,
  isTargetReached,
  noteIndexInBar,
  repsCompleted,
  type Position,
} from './position';

const LOOKAHEAD_MS = 25; // how often the JS loop runs
const SCHEDULE_AHEAD_SEC = 0.1; // schedule up to 100ms into the future
const START_DELAY_SEC = 0.06; // tiny offset so the first click isn't clipped

// --- Scheduler events --------------------------------------------------------
//
// A minimal pub-sub for consumers that shouldn't go through the store: the
// notation's current-note highlight (fires every subdivision, DOM-toggled to
// avoid per-note React renders) and the completion signal the transport layer
// uses to orchestrate auto-advance. All events are emitted at *play time*.

export type SchedulerEvent =
  | { type: 'start' }
  | { type: 'note'; barIndex: number; noteIndexInBar: number }
  | { type: 'complete' }
  /** `discard` = stop without saving the in-progress session (Esc shortcut). */
  | { type: 'stop'; discard?: boolean };

type Listener = (event: SchedulerEvent) => void;
const listeners = new Set<Listener>();

/** Subscribe to scheduler events; returns an unsubscribe function. */
export function onSchedulerEvent(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emit(event: SchedulerEvent): void {
  listeners.forEach((listener) => listener(event));
}

/** One scheduled grid position, published at SCHEDULE time (≈100 ms ahead of
 *  when it sounds) so performance tracking already knows the slot when a
 *  slightly-early hit arrives. Separate from SchedulerEvent: those fire at play
 *  time and drive visuals (SPEC §14, ARCHITECTURE §Performance tracking). */
export interface GridTick {
  time: number;
  barIndex: number;
  noteIndex: number;
  barCount: number;
  subInPulse: number;
  subsPerPulse: number;
  interval: number;
  /** The subdivision-ladder step being played, if any (SPEC §6a). */
  rung?: LadderRung;
}
type GridListener = (tick: GridTick) => void;
const gridListeners = new Set<GridListener>();

export function onGridTick(listener: GridListener): () => void {
  gridListeners.add(listener);
  return () => gridListeners.delete(listener);
}

let audioContext: AudioContext | null = null;
let timerId: number | null = null;

// Bumped on every timeline disruption (start/stop/skip/reset). Play-time
// callbacks scheduled via `atPlayTime` capture the generation and no-op if it
// changed before they fire — so callbacks queued before a Stop (the ~100ms
// already in the audio graph) can't mutate state for a session that's over.
let playGeneration = 0;
let visibilityHandlerRegistered = false;

let nextNoteTime = 0; // AudioContext time of the next tick to schedule
let position: Position = INITIAL_POSITION; // advanced one subdivision at a time

// Lead-in state. `leadInTotal` counts subdivisions (e.g. 16 for a 1-bar count in
// 4/4 sixteenths) so the count-in clicks the exercise's own grid; 0 means there
// is no lead-in / we're already in the main phase. `leadInActive` stays true
// until the first main tick clears the count display.
let leadInTotal = 0;
let leadInDone = 0;
let leadInActive = false;

// Click-dropout state (SPEC §5, Free mode). Recomputed once per bar; `dropoutMuted`
// then gates the click audio for every subdivision in that bar. Random mode steps
// its sequential state per bar. Reset on start/skip so bar 0 is never muted.
let dropoutRandomState: RandomDropoutState = RANDOM_DROPOUT_INITIAL;
let dropoutLastBar = -1;
let dropoutMuted = false;

function resetDropout(): void {
  dropoutRandomState = RANDOM_DROPOUT_INITIAL;
  dropoutLastBar = -1;
  dropoutMuted = false;
}

/** Decide mute for `barIndex` once, when the bar first begins. Reads the live
 *  dropout config; null/Exercise mode means never muted. */
function refreshDropoutForBar(barIndex: number): void {
  if (barIndex === dropoutLastBar) return;
  dropoutLastBar = barIndex;
  const cfg = useMetronomeStore.getState().dropout;
  if (!cfg) {
    dropoutMuted = false;
  } else if (cfg.mode === 'scheduled') {
    dropoutMuted = scheduledMuted(barIndex, cfg.barsOn, cfg.barsOff);
  } else {
    const { muted, state } = stepRandomDropout(
      dropoutRandomState,
      cfg,
      Math.random,
    );
    dropoutRandomState = state;
    dropoutMuted = muted;
  }
}

// Tempo-ramp state (SPEC §6, Free mode). `rampStepsApplied` is the last step
// count pushed to the store BPM; `rampStartTime` anchors the seconds trigger to
// the first main tick. Reset on start/skip.
let rampStepsApplied = 0;
let rampStartTime = -1;

function resetRamp(): void {
  rampStepsApplied = 0;
  rampStartTime = -1;
}

/** Advance the ramp at `audioTime`: update the store BPM when a new step is due
 *  (the next scheduled click then recalculates its interval — ARCHITECTURE
 *  §"BPM changes mid-play"). Returns whether the ramp has reached endBpm. */
function applyRamp(audioTime: number): boolean {
  const { ramp, barsPerRep } = useMetronomeStore.getState();
  if (!ramp) return false;
  if (rampStartTime < 0) rampStartTime = audioTime;

  const reps = repsCompleted(position.barCount, barsPerRep);
  const secondsElapsed = audioTime - rampStartTime;
  const steps = rampSteps(ramp, reps, secondsElapsed);

  if (steps !== rampStepsApplied) {
    rampStepsApplied = steps;
    appTempo(() =>
      useMetronomeStore.getState().setBpm(rampBpmForSteps(ramp, steps)),
    );
  }
  return rampReachedEnd(ramp, rampStepsApplied);
}

/** The app's single AudioContext (created on first use). Exported for the MIDI
 *  layer, which converts hit timestamps onto this clock, and for calibration. */
export function getAudioContext(): AudioContext {
  if (!audioContext) {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    audioContext = new Ctor();
  }
  return audioContext;
}

/** Audition the chosen click voice/levels from Settings: one 4/4 bar of 8ths
 *  at 100 BPM (accent, sub, beat, sub, …). Must be called from a user gesture
 *  (it may create/resume the AudioContext). No-op while the metronome plays. */
export function previewClickSound(): void {
  if (useMetronomeStore.getState().isPlaying) return;
  const ctx = getAudioContext();
  void ctx.resume();
  const step = 60 / 100 / 2;
  const t0 = ctx.currentTime + 0.05;
  for (let i = 0; i < 8; i++) {
    const type = i === 0 ? 'accent' : i % 2 === 0 ? 'beat' : 'sub';
    playClick(ctx, t0 + i * step, type);
  }
}

/** Run `fn` at AudioContext time `time` rather than now — we schedule up to
 *  100ms early, so a timed callback keeps store/visual updates in sync with
 *  what the user actually hears, without the 25ms loop touching React. */
function atPlayTime(time: number, fn: () => void): void {
  const ctx = getAudioContext();
  const gen = playGeneration;
  const delayMs = Math.max(0, (time - ctx.currentTime) * 1000);
  window.setTimeout(() => {
    if (gen === playGeneration) fn();
  }, delayMs);
}

/** Re-anchor the schedule on return from a backgrounded tab. Hidden tabs throttle
 *  the lookahead loop to ~1s while the audio clock keeps running, so on return
 *  `nextNoteTime` is far behind and `loop()` would synchronously fire a burst of
 *  catch-up ticks (a machine-gun of clicks + position thrash). Skip the gap. */
function ensureVisibilityHandler(): void {
  if (visibilityHandlerRegistered) return;
  visibilityHandlerRegistered = true;
  document.addEventListener('visibilitychange', () => {
    if (
      document.visibilityState !== 'visible' ||
      timerId === null ||
      !audioContext
    ) {
      return;
    }
    if (nextNoteTime < audioContext.currentTime) {
      nextNoteTime = audioContext.currentTime + START_DELAY_SEC;
    }
  });
}

/** The ladder being played, or null (SPEC §6a). Its settings are locked while
 *  playing, so this is stable for a session. */
function activeLadder(): LadderPlan | null {
  const { ladder, timeSignature } = useMetronomeStore.getState();
  return ladderPlan(ladder, timeSignature);
}

/** Count-in grid: the session's own subdivision, or plain quarters into a
 *  ladder, which has no single one. */
function leadInSubdivision(): Subdivision {
  return activeLadder() ? 'quarter' : useMetronomeStore.getState().subdivision;
}

/** Publish the current main-phase position (and, on a downbeat, the rep) to the
 *  store at play time. The rep only changes on downbeats; updating there avoids
 *  redundant writes. */
function publishPosition(time: number): void {
  const { pulseInBar, barCount } = position;
  const onDownbeat = isDownbeat(position);
  const barsPerRep = useMetronomeStore.getState().barsPerRep;
  const ladder = activeLadder();
  const rep = ladder
    ? ladderAt(ladder, barCount).stepNumber
    : currentRep(barCount, barsPerRep);

  atPlayTime(time, () => {
    if (!useMetronomeStore.getState().isPlaying) return;
    useMetronomeStore.getState().setPosition(pulseInBar, barCount);
    if (onDownbeat) useMetronomeStore.getState().setCurrentRep(rep);
  });
}

/** Schedule one main-phase click at `time` and push its visuals: the rep/beat
 *  position (store, main beats only) and the note highlight (event, every
 *  subdivision). */
function scheduleMainTick(time: number): void {
  const ladder = activeLadder();
  if (ladder) {
    scheduleLadderTick(time, ladder);
    return;
  }
  const ctx = getAudioContext();
  const { subdivision, timeSignature, accentPattern, barsPerRep, bpm } =
    useMetronomeStore.getState();
  const { isCompound } = getBeatGrouping(timeSignature);
  const subsPerPulse = subdivisionsPerPulse(
    subdivision,
    isCompound,
    timeSignature.denominator,
  );
  const noteIdx = noteIndexInBar(position, subsPerPulse);
  // Bar within the current rep: in Exercise mode `barsPerRep` matches the
  // 2D pattern's length, so this addresses pattern[barIndex] directly.
  const barIdx = position.barCount % Math.max(1, barsPerRep);

  // Click dropout (SPEC §5): on a muted bar, skip the click audio (main beats
  // and subdivisions) but still advance the rep counter and the beat/notation
  // visuals below — the indicator keeps pulsing through muted bars.
  refreshDropoutForBar(position.barCount);

  // The click is a steady timekeeper: an accent on each bar's downbeat (and any
  // Free-mode custom accent pattern), a normal click on the other beats, a quiet
  // click on off-beat subdivisions. Exercise *pattern* accents do NOT boost the
  // click — they're a visual cue in the notation; the drummer plays them against
  // the steady reference (otherwise backbeat grooves stack accents into a noisy
  // cluster).
  if (isMainBeat(position)) {
    const beatAccent =
      accentPattern[position.pulseInBar] ?? position.pulseInBar === 0;
    if (!dropoutMuted) playClick(ctx, time, beatAccent ? 'accent' : 'beat');
    publishPosition(time);
  } else {
    if (!dropoutMuted) playClick(ctx, time, 'sub');
  }

  if (gridListeners.size > 0) {
    const tick: GridTick = {
      time,
      barIndex: barIdx,
      noteIndex: noteIdx,
      barCount: position.barCount,
      subInPulse: position.subTickInPulse,
      subsPerPulse: subsPerPulse,
      interval: 60 / bpm / subsPerPulse,
    };
    gridListeners.forEach((l) => l(tick));
  }

  // Current-note highlight: emit at play time so the notation cursor lands on
  // the note exactly when it sounds (ARCHITECTURE §Note index tracking).
  atPlayTime(time, () => {
    if (!useMetronomeStore.getState().isPlaying) return;
    emit({ type: 'note', barIndex: barIdx, noteIndexInBar: noteIdx });
  });
}

/** scheduleMainTick for a subdivision ladder: the step decides which ticks hold
 *  a note and which are accented. */
function scheduleLadderTick(time: number, plan: LadderPlan): void {
  const { accentPattern, bpm } = useMetronomeStore.getState();
  const { pulseInBar, subTickInPulse, barCount } = position;
  const at = ladderAt(plan, barCount);
  const { rung } = at.step;

  refreshDropoutForBar(barCount);
  const click = ladderClick(
    plan,
    at,
    pulseInBar,
    subTickInPulse,
    accentPattern,
  );
  if (click && !dropoutMuted) playClick(getAudioContext(), time, click);
  if (isMainBeat(position)) publishPosition(time);

  const note = ladderNoteAt(rung, pulseInBar, subTickInPulse);
  if (!note) return;
  const ticksPerPulse = ladderTicksPerPulse(rung);
  const ticksPerNote = rung === 'quarterTriplet' ? 2 : 1;
  gridListeners.forEach((l) =>
    l({
      time,
      barIndex: at.barInStep,
      noteIndex: note.noteIndex,
      barCount,
      subInPulse: subTickInPulse,
      subsPerPulse: ticksPerPulse,
      interval: (60 / bpm / ticksPerPulse) * ticksPerNote,
      rung,
    }),
  );
  atPlayTime(time, () => {
    if (!useMetronomeStore.getState().isPlaying) return;
    emit({
      type: 'note',
      barIndex: at.barInStep,
      noteIndexInBar: note.noteIndex,
    });
  });
}

/** Schedule one lead-in tick at `time`. The lead-in clicks the exercise's own
 *  subdivision grid — a click on every subdivision, the felt pulse accented and
 *  each bar's downbeat extra-accented — so it flows seamlessly into the exercise
 *  rather than a sparse quarter-note count that jars against a subdivided
 *  exercise (SPEC §7). `leadInDone` counts subdivisions. Reps don't advance; on
 *  each felt pulse the beat indicator pulses and the count display updates. */
function scheduleLeadInTick(time: number): void {
  const ctx = getAudioContext();
  const { timeSignature } = useMetronomeStore.getState();
  const { pulsesPerBar, isCompound } = getBeatGrouping(timeSignature);
  const subsPerPulse = subdivisionsPerPulse(
    leadInSubdivision(),
    isCompound,
    timeSignature.denominator,
  );

  const isPulse = leadInDone % subsPerPulse === 0;
  const pulseInBar = Math.floor(leadInDone / subsPerPulse) % pulsesPerBar;
  playClick(
    ctx,
    time,
    isPulse ? (pulseInBar === 0 ? 'accent' : 'beat') : 'sub',
  );

  // The count display + beat indicator update only on the felt pulse.
  if (!isPulse) return;
  const count = pulseInBar + 1;
  atPlayTime(time, () => {
    if (!useMetronomeStore.getState().isPlaying) return;
    useMetronomeStore
      .getState()
      .setCountIn({ current: count, total: pulsesPerBar });
    useMetronomeStore.getState().setPosition(pulseInBar, 0);
  });
}

/** Advance `position` and `nextNoteTime` by one main-phase subdivision, reading
 *  the latest BPM / subdivision / time signature so live changes apply. */
function advanceMain(): void {
  const { bpm, subdivision, timeSignature } = useMetronomeStore.getState();
  const { pulsesPerBar, isCompound } = getBeatGrouping(timeSignature);
  const ladder = activeLadder();
  const subsPerPulse = ladder
    ? ladderTicksPerPulse(ladderAt(ladder, position.barCount).step.rung)
    : subdivisionsPerPulse(subdivision, isCompound, timeSignature.denominator);

  nextNoteTime += 60 / bpm / subsPerPulse;
  position = advancePosition(position, subsPerPulse, pulsesPerBar);
}

/** Finish the session at `time`: play the completion chime instead of a click,
 *  halt scheduling immediately, then at play time flip the store to stopped and
 *  emit `complete` so the transport layer can auto-advance (SPEC §7). */
function finishAt(time: number): void {
  const ctx = getAudioContext();
  playCompletion(ctx, time);

  if (timerId !== null) {
    window.clearInterval(timerId);
    timerId = null;
  }

  atPlayTime(time, () => {
    useMetronomeStore.getState().setPlaying(false);
    emit({ type: 'complete' });
  });
}

/** Process the tick currently described by `nextNoteTime` (and, in the main
 *  phase, `position`). Returns false when the session has finished and the loop
 *  should stop. */
function processTick(): boolean {
  // Lead-in phase: click the exercise's subdivision grid until exhausted, so the
  // count-in shares the exercise's tempo AND click rate (SPEC §7).
  if (leadInDone < leadInTotal) {
    scheduleLeadInTick(nextNoteTime);
    leadInDone += 1;
    const { bpm, timeSignature } = useMetronomeStore.getState();
    const { isCompound } = getBeatGrouping(timeSignature);
    const subsPerPulse = subdivisionsPerPulse(
      leadInSubdivision(),
      isCompound,
      timeSignature.denominator,
    );
    nextNoteTime += 60 / bpm / subsPerPulse;
    return true;
  }

  // First main tick after a lead-in: clear the count display at this downbeat.
  if (leadInActive) {
    leadInActive = false;
    const at = nextNoteTime;
    atPlayTime(at, () => useMetronomeStore.getState().setCountIn(null));
  }

  // Advance the ramp first so this tick (and the auto-stop check) sees the
  // current tempo. Returns whether the ramp has reached its end BPM.
  const rampAtEnd = applyRamp(nextNoteTime);

  const { autoStop, barsPerRep, targetReps, ramp } =
    useMetronomeStore.getState();
  if (isDownbeat(position)) {
    const ladder = activeLadder();
    // Whichever stop condition hits first ends the session (SPEC §6).
    const repTargetHit =
      autoStop &&
      (ladder
        ? position.barCount >= ladder.totalBars
        : isTargetReached(position.barCount, barsPerRep, targetReps));
    const rampEndHit = ramp !== null && ramp.autoStopAtEnd && rampAtEnd;
    if (repTargetHit || rampEndHit) {
      finishAt(nextNoteTime);
      return false;
    }
  }

  scheduleMainTick(nextNoteTime);
  advanceMain();
  return true;
}

/** The lookahead loop: schedule everything that falls due in the next window. */
function loop(): void {
  const ctx = getAudioContext();
  while (nextNoteTime < ctx.currentTime + SCHEDULE_AHEAD_SEC) {
    if (!processTick()) return;
  }
}

/** Start playback. MUST be called from a user gesture (e.g. a click handler)
 *  so the browser allows the AudioContext to run. `leadInBars` prepends a count
 *  of that many bars (pre-roll or count-in) before the exercise begins. */
export async function startMetronome(opts?: {
  leadInBars?: number;
}): Promise<void> {
  if (timerId !== null) return; // already running

  const ctx = getAudioContext();
  if (ctx.state === 'suspended') {
    await ctx.resume();
  }
  ensureVisibilityHandler();
  playGeneration += 1;

  position = INITIAL_POSITION;
  resetDropout();
  resetRamp();
  // A ramped session starts at the ramp's start BPM. Set it before emitting
  // 'start' below so the session recorder captures it as startBpm.
  const ramp = useMetronomeStore.getState().ramp;
  if (ramp) appTempo(() => useMetronomeStore.getState().setBpm(ramp.startBpm));

  const leadInBars = opts?.leadInBars ?? 0;
  if (leadInBars > 0) {
    const { timeSignature } = useMetronomeStore.getState();
    const { pulsesPerBar, isCompound } = getBeatGrouping(timeSignature);
    const subsPerPulse = subdivisionsPerPulse(
      leadInSubdivision(),
      isCompound,
      timeSignature.denominator,
    );
    // Count every subdivision (not just felt pulses) so the lead-in clicks the
    // same grid the exercise will, for a seamless hand-off.
    leadInTotal = pulsesPerBar * subsPerPulse * leadInBars;
    leadInDone = 0;
    leadInActive = true;
  } else {
    leadInTotal = 0;
    leadInDone = 0;
    leadInActive = false;
  }

  nextNoteTime = ctx.currentTime + START_DELAY_SEC;

  useMetronomeStore.getState().setPlaying(true);
  emit({ type: 'start' });
  if (leadInTotal > 0) {
    // Show the count immediately so the rep counter doesn't flash before the
    // first count click (which lands ~START_DELAY_SEC later).
    const { pulsesPerBar } = getBeatGrouping(
      useMetronomeStore.getState().timeSignature,
    );
    useMetronomeStore
      .getState()
      .setCountIn({ current: 1, total: pulsesPerBar });
  }

  loop(); // schedule the first window immediately
  timerId = window.setInterval(loop, LOOKAHEAD_MS);
}

/** Skip the remaining lead-in: begin the exercise on the next pulse (SPEC §7).
 *  No-op outside a lead-in. */
export function skipLeadIn(): void {
  if (timerId === null || leadInTotal === 0 || leadInDone >= leadInTotal) {
    return;
  }
  playGeneration += 1; // cancel any pending lead-in callbacks
  leadInTotal = 0;
  leadInDone = 0;
  leadInActive = true; // the next main tick clears the count display
  position = INITIAL_POSITION;
  resetDropout();
  resetRamp();
  // Re-anchor so the exercise's first downbeat lands a clean START_DELAY_SEC
  // from now rather than at the skipped lead-in pulse's old time (a rushed note).
  nextNoteTime = getAudioContext().currentTime + START_DELAY_SEC;
}

/** True while a lead-in (pre-roll / count-in) is sounding. */
export function isLeadingIn(): boolean {
  return timerId !== null && leadInDone < leadInTotal;
}

/** Restart the rep counter mid-session (R shortcut, SPEC §9): reset the position
 *  and the dropout/ramp anchors so reps count again from 1. No-op when stopped. */
export function resetReps(): void {
  if (timerId === null) return;
  playGeneration += 1; // cancel pending position/rep callbacks from before the reset
  position = INITIAL_POSITION;
  resetDropout();
  resetRamp();
  const ramp = useMetronomeStore.getState().ramp;
  if (ramp) appTempo(() => useMetronomeStore.getState().setBpm(ramp.startBpm));
  useMetronomeStore.getState().setCurrentRep(1);
}

/** Stop playback. Clicks already scheduled within the lookahead window may
 *  still sound (≤100ms) — acceptable per ARCHITECTURE.md. `discard` stops
 *  without saving the in-progress session (Esc shortcut, SPEC §9). */
export function stopMetronome(opts?: { discard?: boolean }): void {
  if (timerId !== null) {
    window.clearInterval(timerId);
    timerId = null;
  }
  // Invalidate any play-time callbacks already queued in the ≤100ms window so a
  // Stop in the final moments can't still fire `complete`/auto-advance or write
  // a stale position (finishAt's callback included).
  playGeneration += 1;
  leadInTotal = 0;
  leadInDone = 0;
  leadInActive = false;
  useMetronomeStore.getState().setPlaying(false);
  emit({ type: 'stop', discard: opts?.discard });
}
