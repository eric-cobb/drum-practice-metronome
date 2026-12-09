// Optional Google account (PLAN-account-sync.md, phase 2: sign-in only; sync
// comes in phase 3). Firebase loads lazily: at startup only if this browser
// was signed in last time, otherwise when you press "Sign in".

import { create } from 'zustand';
import { readLocal, writeLocal } from '../storage';
import { accountsAvailable } from '../sync/firebaseConfig';
import { loadFirebase } from '../sync/firebase';
import type { SignOutOptions } from '../sync/accountData';

export type AccountStatus =
  | 'unavailable' // no Firebase config: local-only build
  | 'loading' // restoring a previous sign-in
  | 'signed-out'
  | 'signing-in'
  | 'signed-in';

export interface AccountUser {
  uid: string;
  name: string | null;
  email: string | null;
  photoURL: string | null;
}

export type SyncStatus =
  | 'off' // not signed in
  | 'syncing'
  | 'synced'
  | 'offline' // will sync when the connection is back
  | 'error'
  | 'other-account'; // this browser's data belongs to another account

interface AccountState {
  status: AccountStatus;
  sync: SyncStatus;
  /** When the last sync pass finished (epoch ms). */
  lastSyncedAt: number | null;
  syncError: string | null;
  user: AccountUser | null;
  /** The last sign-in problem worth showing, or null. */
  error: string | null;
  /** A sign-out or account-data deletion under way (SPEC §15). */
  busy: 'signing-out' | 'deleting' | null;
  signIn: () => Promise<void>;
  /** Sign out, optionally removing this browser's data. Resolves false if
   *  it didn't happen (cancelled, or failed with `error` set). */
  signOut: (options?: SignOutOptions) => Promise<boolean>;
  /** Delete everything in the account, then sign out, optionally removing
   *  this browser's data too. Resolves false on failure (`error` set). */
  deleteSyncedData: (options?: {
    removeLocalData?: boolean;
  }) => Promise<boolean>;
}

/** Set while signed in, so the next startup knows to load Firebase and
 *  restore the session instead of waiting for a click. */
const SIGNED_IN_HINT_KEY = 'metronome-account-signed-in';
/** Set (per tab) while a redirect sign-in is under way, so the reload knows to
 *  collect its result. */
const REDIRECT_PENDING_KEY = 'metronome-account-redirect';
/** How long restoring a saved sign-in may take before giving up. */
const RESTORE_TIMEOUT_MS = 15_000;

function sessionFlag(key: string, value?: boolean): boolean {
  try {
    if (value === true) sessionStorage.setItem(key, '1');
    if (value === false) sessionStorage.removeItem(key);
    return sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

// --- Pure helpers (tested) ---------------------------------------------------

/** Firebase error codes that just mean "you closed the window": no message. */
const QUIET_CODES = new Set([
  'auth/popup-closed-by-user',
  'auth/cancelled-popup-request',
  'auth/user-cancelled',
]);

/** Codes where a popup can't work here, so fall back to a full-page redirect. */
const REDIRECT_CODES = new Set([
  'auth/popup-blocked',
  'auth/operation-not-supported-in-this-environment',
]);

export function errorCode(err: unknown): string {
  return typeof err === 'object' && err !== null && 'code' in err
    ? String((err as { code: unknown }).code)
    : '';
}

export const shouldFallBackToRedirect = (err: unknown): boolean =>
  REDIRECT_CODES.has(errorCode(err));

/** A short message for a sign-in failure, or null when there's nothing to
 *  say (you cancelled). */
export function signInErrorMessage(err: unknown): string | null {
  const code = errorCode(err);
  if (QUIET_CODES.has(code)) return null;
  if (code === 'auth/network-request-failed')
    return "Couldn't reach Google. Check your connection and try again.";
  if (code === 'auth/unauthorized-domain')
    return "Sign-in isn't set up for this address yet.";
  return 'Sign-in failed. Please try again.';
}

/** Installed-app mode (home-screen PWA), where popups are unreliable,
 *  especially on iOS: go straight to a redirect there. */
function isStandalone(): boolean {
  try {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true
    );
  } catch {
    return false;
  }
}

// --- Store ---------------------------------------------------------------------

export const useAccountStore = create<AccountState>((set) => ({
  status: accountsAvailable ? 'signed-out' : 'unavailable',
  user: null,
  error: null,
  sync: 'off',
  lastSyncedAt: null,
  syncError: null,
  busy: null,

  signIn: async () => {
    if (!accountsAvailable) return;
    set({ status: 'signing-in', error: null });
    try {
      const { auth, authModule } = await loadFirebase();
      watchAuth();
      const provider = new authModule.GoogleAuthProvider();
      // A redirect reloads the app; the hint makes the reload pick up the
      // result (initAccount), and is cleared again if it didn't sign you in.
      const resolver = authModule.browserPopupRedirectResolver;
      const redirect = () => {
        writeLocal(SIGNED_IN_HINT_KEY, '1');
        sessionFlag(REDIRECT_PENDING_KEY, true);
        return authModule.signInWithRedirect(auth, provider, resolver);
      };
      if (isStandalone()) {
        await redirect();
        return; // the page navigates away
      }
      try {
        await authModule.signInWithPopup(auth, provider, resolver);
      } catch (err) {
        if (!shouldFallBackToRedirect(err)) throw err;
        await redirect();
      }
      // onAuthStateChanged (watchAuth) moves the status to signed-in.
    } catch (err) {
      const message = signInErrorMessage(err);
      if (message) console.error('Sign-in failed.', err);
      set({ status: 'signed-out', error: message });
    }
  },

  signOut: async (options = {}) => {
    set({ busy: 'signing-out', error: null });
    try {
      const [{ withSyncPaused }, { signOutWithOptions }] = await Promise.all([
        import('../sync/controller'),
        import('../sync/accountData'),
      ]);
      return await withSyncPaused((account) =>
        signOutWithOptions(account, firebaseSignOut, options),
      );
    } catch (err) {
      console.error('Sign-out failed.', err);
      set({ error: "Couldn't sign out. Please try again." });
      return false;
    } finally {
      set({ busy: null });
    }
  },

  deleteSyncedData: async (options = {}) => {
    const uid = useAccountStore.getState().user?.uid;
    if (!uid) return false;
    set({ busy: 'deleting', error: null });
    try {
      const [{ withSyncPaused }, { deleteAccountAndSignOut }] =
        await Promise.all([
          import('../sync/controller'),
          import('../sync/accountData'),
        ]);
      await withSyncPaused(async (account) => {
        const remote =
          account?.uid === uid
            ? account.remote
            : (await import('../sync/firestoreRemote')).createFirestoreRemote(
                uid,
              );
        await deleteAccountAndSignOut(
          { uid, remote },
          firebaseSignOut,
          options,
        );
      });
      return true;
    } catch (err) {
      console.error('Deleting synced data failed.', err);
      set({
        error:
          "Couldn't delete your synced data. Check your connection and try again.",
      });
      return false;
    } finally {
      set({ busy: null });
    }
  },
}));

async function firebaseSignOut(): Promise<void> {
  const { auth, authModule } = await loadFirebase();
  await authModule.signOut(auth);
}

let watching = false;

/** Mirror Firebase's auth state into the store (once). */
function watchAuth(): void {
  if (watching) return;
  watching = true;
  void loadFirebase().then(({ auth, authModule }) => {
    authModule.onAuthStateChanged(auth, (u) => {
      if (u) {
        writeLocal(SIGNED_IN_HINT_KEY, '1');
        useAccountStore.setState({
          status: 'signed-in',
          error: null,
          user: {
            uid: u.uid,
            name: u.displayName,
            email: u.email,
            photoURL: u.photoURL,
          },
        });
      } else {
        writeLocal(SIGNED_IN_HINT_KEY, '');
        useAccountStore.setState((s) => ({
          // Keep "signing-in" while a popup is still open.
          status: s.status === 'signing-in' ? 'signing-in' : 'signed-out',
          user: null,
        }));
      }
    });
    // Back from a redirect sign-in: collect its result, surfacing a failure
    // (the popup path reports its own). Skipped otherwise, since it loads
    // the redirect helper frame.
    if (sessionFlag(REDIRECT_PENDING_KEY)) {
      sessionFlag(REDIRECT_PENDING_KEY, false);
      authModule
        .getRedirectResult(auth, authModule.browserPopupRedirectResolver)
        .catch((err) => {
          const message = signInErrorMessage(err);
          if (message) console.error('Sign-in failed.', err);
          useAccountStore.setState({ status: 'signed-out', error: message });
        });
    }
  });
}

/** Call once at startup. Restores a previous sign-in (loading Firebase) only
 *  if this browser was signed in last time; otherwise loads nothing. */
export function initAccount(): void {
  if (!accountsAvailable) return;
  if (readLocal(SIGNED_IN_HINT_KEY) !== '1') return;
  useAccountStore.setState({ status: 'loading' });
  watchAuth();
  const giveUp = (err?: unknown) => {
    if (useAccountStore.getState().status !== 'loading') return;
    if (err) console.error('Could not restore sign-in.', err);
    useAccountStore.setState({
      status: 'signed-out',
      error: "Couldn't restore your sign-in. Check your connection.",
    });
  };
  loadFirebase().catch(giveUp);
  window.setTimeout(giveUp, RESTORE_TIMEOUT_MS);
}
