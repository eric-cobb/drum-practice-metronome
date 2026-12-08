// Tempo changes the app makes itself (loading an exercise, the progression
// step-up, restoring a saved tempo, tempo-ramp steps) run inside `appTempo`,
// so the App's BPM subscriber can tell them apart from a tempo the user set by
// hand, which is remembered per exercise (SetState.manualBpm).
let appTempoDepth = 0;

export function isAppTempoChange(): boolean {
  return appTempoDepth > 0;
}

export function appTempo(fn: () => void): void {
  appTempoDepth += 1;
  try {
    fn();
  } finally {
    appTempoDepth -= 1;
  }
}
