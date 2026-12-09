// @vitest-environment jsdom
// Pausing sync for sign-out and account deletion (SPEC §15).
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db/schema';
import { useAccountStore } from '../state/account';
import { useExerciseStore } from '../state/exercises';
import { initSync, withSyncPaused } from './controller';
import { FakeRemote } from './fakeRemote.testing';
import { enqueueOne } from './outbox';

const remote = new FakeRemote();
const user = { uid: 'user-1', name: null, email: null, photoURL: null };
const settle = () => new Promise((r) => setTimeout(r, 20));

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  localStorage.clear();
  await useExerciseStore.getState().initSets();
});

describe('withSyncPaused', () => {
  it('waits for the pass in progress, then hands over the account', async () => {
    initSync(async () => remote);
    useAccountStore.setState({ status: 'signed-in', user });
    await settle();
    expect(useAccountStore.getState().sync).toBe('synced');

    let finished = false;
    const pass = remote.write.bind(remote);
    remote.write = async (w) => {
      await settle();
      await pass(w);
      finished = true;
    };
    await enqueueOne('setState', useExerciseStore.getState().activeSetId);
    const { syncNow } = await import('./controller');
    void syncNow();

    const got = await withSyncPaused(async (account) => {
      expect(finished).toBe(true);
      return account;
    });
    expect(got).toMatchObject({ uid: 'user-1' });
    remote.write = pass;

    // Paused: local changes don't sync.
    const before = remote.writes.length;
    await syncNow();
    expect(remote.writes.length).toBe(before);
  });

  it('resumes syncing when the action fails while still signed in', async () => {
    await expect(
      withSyncPaused(async () => {
        throw new Error('nope');
      }),
    ).rejects.toThrow('nope');
    // The previous test left sync paused with no account, so nothing resumes;
    // sign in again and fail an action.
    useAccountStore.setState({ status: 'signed-out', user: null });
    useAccountStore.setState({ status: 'signed-in', user });
    await settle();
    await expect(
      withSyncPaused(async () => {
        throw new Error('nope');
      }),
    ).rejects.toThrow();
    const before = remote.writes.length;
    await enqueueOne('setState', useExerciseStore.getState().activeSetId);
    const { syncNow } = await import('./controller');
    await syncNow(); // may only queue a pass behind the one resuming started
    await settle();
    expect(remote.writes.length).toBeGreaterThan(before);
  });
});
