// Lazy Firebase setup (PLAN-account-sync.md). The SDK is only downloaded when
// someone signs in, or at startup for someone who signed in before, so people
// who never use an account don't pay for it.

import type { Auth } from 'firebase/auth';
import type { FirebaseApp } from 'firebase/app';
import { firebaseConfig } from './firebaseConfig';

export interface FirebaseHandles {
  app: FirebaseApp;
  auth: Auth;
  authModule: typeof import('firebase/auth');
}

/** Local development against the Firebase emulators (`npm run emulators`)
 *  instead of the real project. */
export const useEmulators = import.meta.env.VITE_FIREBASE_EMULATORS === '1';

let loading: Promise<FirebaseHandles> | null = null;

export function loadFirebase(): Promise<FirebaseHandles> {
  if (!firebaseConfig) {
    return Promise.reject(new Error('Firebase is not configured.'));
  }
  const config = firebaseConfig;
  loading ??= (async () => {
    const [{ initializeApp }, authModule] = await Promise.all([
      import('firebase/app'),
      import('firebase/auth'),
    ]);
    const app = initializeApp(config);
    // Not getAuth(): that also sets up the popup/redirect helper, which loads
    // a hidden frame from the auth domain at startup and holds up restoring
    // a saved sign-in until it loads (forever, where third-party frames are
    // blocked). The helper is passed only to the calls that need it.
    const auth = authModule.initializeAuth(app, {
      persistence: [
        authModule.indexedDBLocalPersistence,
        authModule.browserLocalPersistence,
      ],
    });
    if (useEmulators) {
      authModule.connectAuthEmulator(auth, 'http://127.0.0.1:9099', {
        disableWarnings: true,
      });
    }
    return { app, auth, authModule };
  })();
  // Allow a retry after a failed download (offline, say).
  loading.catch(() => {
    loading = null;
  });
  return loading;
}
