import { useEffect } from 'react';
import { useMetronomeStore } from '../state/metronome';
import { usePreferences } from '../state/preferences';

export function isWakeLockSupported(): boolean {
  return typeof navigator !== 'undefined' && 'wakeLock' in navigator;
}

/** Hold a screen wake lock while the metronome plays (Settings → "Keep screen
 *  awake"), so a tablet on a music stand doesn't dim mid-exercise. The browser
 *  drops the lock whenever the page is hidden, so it's re-requested when the
 *  page becomes visible again and playback is still running. Released on stop
 *  — between auto-advanced exercises the lock is dropped and re-taken, which is
 *  harmless. Unsupported browsers (or a denied request) silently do nothing. */
export function useWakeLock(): void {
  const isPlaying = useMetronomeStore((s) => s.isPlaying);
  const keepAwake = usePreferences((s) => s.keepAwake);

  useEffect(() => {
    if (!isPlaying || !keepAwake || !isWakeLockSupported()) return;
    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;

    const acquire = async () => {
      if (document.visibilityState !== 'visible' || (sentinel && !sentinel.released)) {
        return;
      }
      try {
        const lock = await navigator.wakeLock.request('screen');
        if (cancelled) void lock.release();
        else sentinel = lock;
      } catch {
        /* denied (battery saver, permissions policy) — nothing to do */
      }
    };
    const onVisibility = () => void acquire();

    void acquire();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      void sentinel?.release().catch(() => {});
    };
  }, [isPlaying, keepAwake]);
}
