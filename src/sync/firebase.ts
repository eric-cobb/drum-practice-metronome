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
    const auth = authModule.getAuth(app);
    return { app, auth, authModule };
  })();
  // Allow a retry after a failed download (offline, say).
  loading.catch(() => {
    loading = null;
  });
  return loading;
}
