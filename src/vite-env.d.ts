/// <reference types="vite/client" />

// Firebase web config for account sign-in (PLAN-account-sync.md). All
// optional: without them, the Account section is hidden and the app stays
// local-only.
interface ImportMetaEnv {
  readonly VITE_FIREBASE_API_KEY?: string;
  readonly VITE_FIREBASE_AUTH_DOMAIN?: string;
  readonly VITE_FIREBASE_PROJECT_ID?: string;
  readonly VITE_FIREBASE_STORAGE_BUCKET?: string;
  readonly VITE_FIREBASE_MESSAGING_SENDER_ID?: string;
  readonly VITE_FIREBASE_APP_ID?: string;
  /** '1' to use the local Firebase emulators (development only). */
  readonly VITE_FIREBASE_EMULATORS?: string;
}
