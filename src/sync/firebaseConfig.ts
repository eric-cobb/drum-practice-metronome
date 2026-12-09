// Firebase web config, read from Vite env vars (PLAN-account-sync.md). These
// identify the Firebase project and ship in the bundle; they aren't secrets.
// Firestore security rules are what protect the data.

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

type Env = Partial<Record<string, string | undefined>>;

/** The config from env vars, or null if any required value is missing, in
 *  which case accounts are turned off and the app stays local-only. */
export function readFirebaseConfig(env: Env): FirebaseWebConfig | null {
  const get = (k: string) => env[k]?.trim() || undefined;
  const apiKey = get('VITE_FIREBASE_API_KEY');
  const authDomain = get('VITE_FIREBASE_AUTH_DOMAIN');
  const projectId = get('VITE_FIREBASE_PROJECT_ID');
  const appId = get('VITE_FIREBASE_APP_ID');
  if (!apiKey || !authDomain || !projectId || !appId) return null;
  return {
    apiKey,
    authDomain,
    projectId,
    appId,
    storageBucket: get('VITE_FIREBASE_STORAGE_BUCKET'),
    messagingSenderId: get('VITE_FIREBASE_MESSAGING_SENDER_ID'),
  };
}

export const firebaseConfig = readFirebaseConfig(import.meta.env);
export const accountsAvailable = firebaseConfig !== null;
