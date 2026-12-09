// Decides when to sync (PLAN-account-sync.md): when you sign in, a few
// seconds after a local change, when the tab comes back into view, when the
// connection returns, and every few minutes while the app is open. One pass
// at a time; a request during a pass runs another right after.

import { useAccountStore } from '../state/account';
import { OtherAccountError, syncOnce } from './engine';
import { onEnqueue } from './outbox';
import type { Remote } from './remote';

const CHANGE_DELAY_MS = 4_000;
const PERIODIC_MS = 5 * 60_000;

let active: { uid: string; remote: Remote } | null = null;
let running = false;
/** Settles when the pass in progress (if any) finishes. */
let idle: Promise<void> = Promise.resolve();
let again = false;
let changeTimer: number | null = null;

function errorCode(err: unknown): string {
  return typeof err === 'object' && err !== null && 'code' in err
    ? String((err as { code: unknown }).code)
    : '';
}

function describe(
  err: unknown,
): Pick<ReturnType<typeof useAccountStore.getState>, 'sync' | 'syncError'> {
  if (err instanceof OtherAccountError) {
    return {
      sync: 'other-account',
      syncError:
        "This browser's practice history belongs to another account, so it isn't synced. Sign in with that account to sync it.",
    };
  }
  const code = errorCode(err);
  if (!navigator.onLine || code === 'unavailable') {
    return { sync: 'offline', syncError: null };
  }
  if (code === 'permission-denied') {
    return {
      sync: 'error',
      syncError: 'The account database refused the sync (permissions).',
    };
  }
  return { sync: 'error', syncError: "Couldn't sync. It'll try again." };
}

export async function syncNow(): Promise<void> {
  if (!active) return;
  if (running) {
    again = true;
    return;
  }
  running = true;
  let finished = () => {};
  idle = new Promise((resolve) => (finished = resolve));
  const { uid, remote } = active;
  useAccountStore.setState({ sync: 'syncing', syncError: null });
  try {
    await syncOnce(remote, uid);
    if (active?.uid === uid) {
      useAccountStore.setState({
        sync: 'synced',
        lastSyncedAt: Date.now(),
        syncError: null,
      });
    }
  } catch (err) {
    if (!(err instanceof OtherAccountError) && errorCode(err) !== 'unavailable')
      console.error('Sync failed.', err);
    if (active?.uid === uid) useAccountStore.setState(describe(err));
  } finally {
    running = false;
    finished();
  }
  if (again && active) {
    again = false;
    void syncNow();
  }
}

function scheduleSoon(): void {
  if (!active) return;
  if (changeTimer !== null) window.clearTimeout(changeTimer);
  changeTimer = window.setTimeout(() => {
    changeTimer = null;
    void syncNow();
  }, CHANGE_DELAY_MS);
}

const onVisible = () => {
  if (document.visibilityState === 'visible') void syncNow();
};
const onOnline = () => void syncNow();

let unsubscribeEnqueue: (() => void) | null = null;
let periodic: number | null = null;

function start(uid: string, remote: Remote): void {
  stop();
  active = { uid, remote };
  unsubscribeEnqueue = onEnqueue(scheduleSoon);
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', onOnline);
  periodic = window.setInterval(() => {
    if (document.visibilityState === 'visible') void syncNow();
  }, PERIODIC_MS);
  void syncNow();
}

function stop(): void {
  active = null;
  unsubscribeEnqueue?.();
  unsubscribeEnqueue = null;
  document.removeEventListener('visibilitychange', onVisible);
  window.removeEventListener('online', onOnline);
  if (periodic !== null) window.clearInterval(periodic);
  if (changeTimer !== null) window.clearTimeout(changeTimer);
  periodic = changeTimer = null;
}

/** Stop syncing and wait for a pass in progress to finish, then run `fn` with
 *  the account sync was using (null if it hadn't started). Used to sign out
 *  or delete the account's data without a sync writing in between. If `fn`
 *  throws while still signed in to that account, syncing resumes. On success
 *  it stays stopped: the caller signs out next. */
export async function withSyncPaused<T>(
  fn: (current: { uid: string; remote: Remote } | null) => Promise<T>,
): Promise<T> {
  const current = active;
  stop();
  await idle;
  try {
    return await fn(current);
  } catch (err) {
    const { status, user } = useAccountStore.getState();
    if (
      current &&
      !active &&
      status === 'signed-in' &&
      user?.uid === current.uid
    )
      start(current.uid, current.remote);
    throw err;
  }
}

let initialized = false;

/** Call once at startup: syncs while signed in. `makeRemote` is injectable
 *  for tests; the default loads the Firestore remote lazily. */
export function initSync(
  makeRemote: (uid: string) => Promise<Remote> = async (uid) =>
    (await import('./firestoreRemote')).createFirestoreRemote(uid),
): void {
  if (initialized) return;
  initialized = true;
  let currentUid: string | null = null;
  const react = (uid: string | null) => {
    if (uid === currentUid) return;
    currentUid = uid;
    if (!uid) {
      stop();
      useAccountStore.setState({ sync: 'off', syncError: null });
      return;
    }
    void makeRemote(uid)
      .then((remote) => {
        if (currentUid === uid) start(uid, remote);
      })
      .catch((err) => {
        console.error('Could not load sync.', err);
        useAccountStore.setState(describe(err));
      });
  };
  react(useAccountStore.getState().user?.uid ?? null);
  useAccountStore.subscribe((s) =>
    react(s.status === 'signed-in' ? (s.user?.uid ?? null) : null),
  );
}
