// Optional Google account (PLAN-account-sync.md, phase 2: sign-in only; sync
// comes in phase 3). Firebase loads lazily: at startup only if this browser
// was signed in last time, otherwise when you press "Sign in".

import { create } from 'zustand';
import { readLocal, writeLocal } from '../storage';
import { accountsAvailable } from '../sync/firebaseConfig';
import { loadFirebase } from '../sync/firebase';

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

interface AccountState {
  status: AccountStatus;
  user: AccountUser | null;
  /** The last sign-in problem worth showing, or null. */
  error: string | null;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}

/** Set while signed in, so the next startup knows to load Firebase and
 *  restore the session instead of waiting for a click. */
const SIGNED_IN_HINT_KEY = 'metronome-account-signed-in';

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

  signIn: async () => {
    if (!accountsAvailable) return;
    set({ status: 'signing-in', error: null });
    try {
      const { auth, authModule } = await loadFirebase();
      watchAuth();
      const provider = new authModule.GoogleAuthProvider();
      // A redirect reloads the app; the hint makes the reload pick up the
      // result (initAccount), and is cleared again if it didn't sign you in.
      const redirect = () => {
        writeLocal(SIGNED_IN_HINT_KEY, '1');
        return authModule.signInWithRedirect(auth, provider);
      };
      if (isStandalone()) {
        await redirect();
        return; // the page navigates away
      }
      try {
        await authModule.signInWithPopup(auth, provider);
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

  signOut: async () => {
    try {
      const { auth, authModule } = await loadFirebase();
      await authModule.signOut(auth);
    } catch (err) {
      console.error('Sign-out failed.', err);
    }
  },
}));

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
    // Surface a failed redirect sign-in (the popup path reports its own).
    authModule.getRedirectResult(auth).catch((err) => {
      const message = signInErrorMessage(err);
      if (message) console.error('Sign-in failed.', err);
      useAccountStore.setState({ status: 'signed-out', error: message });
    });
  });
}

/** Call once at startup. Restores a previous sign-in (loading Firebase) only
 *  if this browser was signed in last time; otherwise loads nothing. */
export function initAccount(): void {
  if (!accountsAvailable) return;
  if (readLocal(SIGNED_IN_HINT_KEY) !== '1') return;
  useAccountStore.setState({ status: 'loading' });
  watchAuth();
  loadFirebase().catch((err) => {
    console.error('Could not load the account service.', err);
    useAccountStore.setState({
      status: 'signed-out',
      error: "Couldn't restore your sign-in. Check your connection.",
    });
  });
}
