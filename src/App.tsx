import { useEffect } from 'react';
import { Analytics } from '@vercel/analytics/react';
import { AppShell } from './components/AppShell/AppShell';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ConfirmHost } from './components/ConfirmHost';
import { isAppTempoChange, useExerciseStore } from './state/exercises';
import { useSessionStore } from './state/sessions';
import { initAccount } from './state/account';
import { initSync } from './sync/controller';
import { migrateProgressMarks, useProgressStore } from './state/progress';
import { useMetronomeStore } from './state/metronome';
import { useModeStore } from './state/mode';
import { loadFreeConfig, saveFreeConfig } from './state/freeConfig';
import { initTransport } from './audio/transport';
import { initSessionRecorder } from './audio/sessionRecorder';
import { initTracking } from './tracking/tracker';
import { requestPersistentStorage } from './db/persistence';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useWakeLock } from './hooks/useWakeLock';

/** App root (DESIGN-v2 §5). Runs one-time initialization, then renders the v2
 *  app shell (persistent sidebar + four-view router). */
export default function App() {
  const initSets = useExerciseStore((s) => s.initSets);
  const loadSessions = useSessionStore((s) => s.load);
  const loadProgressForSet = useProgressStore((s) => s.loadSet);

  useKeyboardShortcuts();
  useWakeLock();

  // Discover bundled + user-imported sets, load the session log and the active
  // set's progress cache, wire up auto-advance and session capture, and request
  // persistent storage (SPEC §4, §7). `initSets` is async because user-imported
  // sets come from Dexie; the progress prime happens after it resolves.
  useEffect(() => {
    // IndexedDB can be blocked (Firefox private windows, strict modes) or full;
    // degrade to the bundled sets rather than letting a rejection break startup.
    const setsReady = initSets()
      .then(() => {
        const ex = useExerciseStore.getState();
        if (ex.activeSetId) void loadProgressForSet(ex.activeSetId);
        // One-time: record progress marks for progress saved before they
        // existed, so it can be rebuilt from the session log (account sync).
        void migrateProgressMarks(
          ex.availableSets.flatMap((summary) => {
            const set = ex.getSet(summary.id);
            return set ? [{ id: set.id, defaultBpm: set.defaultBpm }] : [];
          }),
        ).catch((err) => console.error('Progress mark migration failed.', err));
        // initSets applies the active exercise's config even when starting in
        // Free mode; in Free mode, restore the persisted Free config over it.
        if (useModeStore.getState().mode !== 'exercise') {
          const free = loadFreeConfig();
          if (free) useMetronomeStore.getState().applyConfig(free);
        }
      })
      .catch((err) =>
        console.error('Set loading failed; using bundled only.', err),
      );
    initTransport();
    initAccount();
    initSync();
    initTracking();
    initSessionRecorder();
    const sessionsReady = loadSessions().catch((err) =>
      console.error('Session history unavailable (IndexedDB blocked?).', err),
    );
    // Exercises start at last completed tempo + 5 (tempoProgression.ts). The
    // sets and the session log load in parallel, so apply it once both are in,
    // unless the user has already started playing.
    void Promise.all([setsReady, sessionsReady]).then(() => {
      if (useModeStore.getState().mode !== 'exercise') return;
      if (useMetronomeStore.getState().isPlaying) return;
      useExerciseStore.getState().applyHistoryTempo();
    });
    // Finishing the last exercise of a set leaves you on it (no auto-advance),
    // so step its tempo up for the next run once that session is saved. Other
    // completions advance to the next exercise, which carries the live tempo.
    const unsubscribeSessions = useSessionStore.subscribe((state, prev) => {
      if (state.sessions.length <= prev.sessions.length) return;
      const ex = useExerciseStore.getState();
      if (!ex.setComplete || useModeStore.getState().mode !== 'exercise')
        return;
      if (useMetronomeStore.getState().isPlaying) return;
      ex.applyHistoryTempo();
    });
    void requestPersistentStorage();

    // Persist the live BPM into the active set's SetState as the user adjusts
    // it. Debounced via a 200ms tail so slider drags don't write on every event.
    // A tempo the user sets by hand (not one the app applies itself) is also
    // remembered for the current exercise, so it survives reloads until the
    // exercise is next completed (tempoProgression.ts). The exercise id and
    // time are captured at the change, not when the debounce fires.
    let debounce: number | null = null;
    let pendingManual: { exerciseId: string; bpm: number; at: number } | null =
      null;
    const unsubscribe = useMetronomeStore.subscribe((state, prev) => {
      if (state.bpm === prev.bpm) return;
      if (useModeStore.getState().mode !== 'exercise') return;
      const appChange = isAppTempoChange();
      const exerciseId = useExerciseStore.getState().currentExerciseId;
      if (!appChange && exerciseId) {
        pendingManual = { exerciseId, bpm: state.bpm, at: Date.now() };
      }
      if (debounce !== null) window.clearTimeout(debounce);
      debounce = window.setTimeout(() => {
        const ex = useExerciseStore.getState();
        // Re-check the mode: switching to Free applies the Free tempo while
        // the mode still reads 'exercise', which shouldn't land in the set.
        if (useModeStore.getState().mode === 'exercise')
          ex.syncActiveBpm(state.bpm);
        if (pendingManual) {
          ex.recordManualBpm(
            pendingManual.exerciseId,
            pendingManual.bpm,
            pendingManual.at,
          );
          pendingManual = null;
        }
      }, 200);
    });

    // Persist Free-mode config (tempo/meter/subdivision/reps/accents) so a reload
    // keeps it. Exercise mode persists per-set above, so skip it here.
    let freeDebounce: number | null = null;
    const unsubscribeFree = useMetronomeStore.subscribe((state, prev) => {
      if (useModeStore.getState().mode === 'exercise') return;
      if (
        state.bpm === prev.bpm &&
        state.timeSignature === prev.timeSignature &&
        state.subdivision === prev.subdivision &&
        state.barsPerRep === prev.barsPerRep &&
        state.targetReps === prev.targetReps &&
        state.accentPattern === prev.accentPattern
      ) {
        return;
      }
      if (freeDebounce !== null) window.clearTimeout(freeDebounce);
      freeDebounce = window.setTimeout(() => {
        const s = useMetronomeStore.getState();
        saveFreeConfig({
          bpm: s.bpm,
          timeSignature: s.timeSignature,
          subdivision: s.subdivision,
          barsPerRep: s.barsPerRep,
          targetReps: s.targetReps,
          accentPattern: s.accentPattern,
        });
      }, 200);
    });

    return () => {
      if (debounce !== null) window.clearTimeout(debounce);
      if (freeDebounce !== null) window.clearTimeout(freeDebounce);
      unsubscribe();
      unsubscribeFree();
      unsubscribeSessions();
    };
  }, [initSets, loadSessions, loadProgressForSet]);

  return (
    <div className="h-full text-fg">
      <ErrorBoundary>
        <AppShell />
      </ErrorBoundary>
      <ConfirmHost />

      {/* Anonymous page-view analytics on production deploys only. Mounted at
       *  the root so it doesn't remount on view/sheet changes; renders nothing
       *  visible. Disabled automatically in dev (per @vercel/analytics docs).
       *  See README §Privacy. */}
      <Analytics />
    </div>
  );
}
