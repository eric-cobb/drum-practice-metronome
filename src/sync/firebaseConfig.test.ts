import { describe, expect, it } from 'vitest';
import { readFirebaseConfig } from './firebaseConfig';

const full = {
  VITE_FIREBASE_API_KEY: 'key',
  VITE_FIREBASE_AUTH_DOMAIN: 'demo.firebaseapp.com',
  VITE_FIREBASE_PROJECT_ID: 'demo',
  VITE_FIREBASE_APP_ID: '1:2:web:3',
  VITE_FIREBASE_STORAGE_BUCKET: 'demo.firebasestorage.app',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '2',
};

describe('readFirebaseConfig', () => {
  it('reads a complete config', () => {
    expect(readFirebaseConfig(full)).toEqual({
      apiKey: 'key',
      authDomain: 'demo.firebaseapp.com',
      projectId: 'demo',
      appId: '1:2:web:3',
      storageBucket: 'demo.firebasestorage.app',
      messagingSenderId: '2',
    });
  });

  it('turns accounts off when a required value is missing or blank', () => {
    expect(readFirebaseConfig({})).toBeNull();
    expect(
      readFirebaseConfig({ ...full, VITE_FIREBASE_API_KEY: '  ' }),
    ).toBeNull();
    const { VITE_FIREBASE_APP_ID: _drop, ...noApp } = full;
    void _drop;
    expect(readFirebaseConfig(noApp)).toBeNull();
  });

  it('treats the storage bucket and sender id as optional', () => {
    const {
      VITE_FIREBASE_STORAGE_BUCKET: _a,
      VITE_FIREBASE_MESSAGING_SENDER_ID: _b,
      ...minimal
    } = full;
    void _a;
    void _b;
    expect(readFirebaseConfig(minimal)).toMatchObject({ projectId: 'demo' });
  });
});
