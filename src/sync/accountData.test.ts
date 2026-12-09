// @vitest-environment jsdom
// Settings → Account data controls (SPEC §15) against an in-memory account:
// removing this browser's data on sign-out, and deleting the account's data.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../db/schema';
import { useExerciseStore } from '../state/exercises';
import { completeMarkKey, useProgressStore } from '../state/progress';
import { useSessionStore } from '../state/sessions';
import type { Session, UserSet } from '../types';
import { deleteAccountAndSignOut, signOutWithOptions } from './accountData';
import { syncOnce, syncOwner } from './engine';
import { FakeRemote } from './fakeRemote.testing';
import { sessionSyncId } from './ids';
import { removeLocalData } from './localData';
import { enqueueOne } from './outbox';

const UID = 'user-1';
const OWNER_KEY = 'metronome-sync-owner';
const CURSOR_KEY = 'metronome-sync-cursor';
const SET_STATES_KEY = 'metronome-set-states';
let remote: FakeRemote;
let SET = '';
let EX = '';

function session(startTime: number): Session {
  return {
    startTime,
    endTime: startTime + 60_000,
    durationSeconds: 60,
    mode: 'exercise',
    exerciseName: '',
    exerciseSetId: SET,
    exerciseId: EX,
    startBpm: 90,
    endBpm: 90,
    timeSignature: { numerator: 4, denominator: 4 },
    subdivision: 'eighth',
    barsPerRep: 2,
    targetReps: 20,
    repsCompleted: 20,
    dropoutConfig: null,
    rampConfig: null,
    completed: true,
    notes: '',
  };
}

/** An imported set: a copy of the bundled one under another id. */
function userSet(id: string): UserSet {
  const { origin: _o, ...data } = useExerciseStore.getState().getSet(SET)!;
  void _o;
  return { id, importedAt: 1, updatedAt: 1, data: { ...data, id } };
}

/** A browser with history, an imported set, a mark and a hit log. */
async function fillBrowser(): Promise<Session> {
  const s = session(10_000);
  const id = await useSessionStore.getState().saveSession(s);
  await db.hitLogs.put({ sessionId: id } as never);
  await useProgressStore.getState().record(s, 80);
  await db.progressMarks.put({
    key: completeMarkKey(SET, EX),
    type: 'complete',
    setId: SET,
    exerciseId: EX,
    at: 5,
    bpm: 90,
  } as never);
  await db.userSets.put(userSet('mine'));
  await enqueueOne('userSet', 'mine');
  return s;
}

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  localStorage.clear();
  useSessionStore.setState({ sessions: [], loaded: false });
  useProgressStore.setState({ bySet: {} });
  useExerciseStore.setState({
    activeSetId: '',
    loadedSet: null,
    setStates: {},
  });
  await useExerciseStore.getState().initSets();
  const set = useExerciseStore.getState().loadedSet!;
  SET = set.id;
  EX = set.exercises[0].id;
  remote = new FakeRemote();
});

describe('removeLocalData', () => {
  it('empties every synced table and key, and the stores reload empty', async () => {
    await fillBrowser();
    await syncOnce(remote, UID);
    expect(syncOwner()).toBe(UID);
    expect(useSessionStore.getState().sessions).toHaveLength(1);

    await removeLocalData();

    for (const t of [
      db.sessions,
      db.hitLogs,
      db.exerciseProgress,
      db.progressMarks,
      db.userSets,
      db.syncOutbox,
    ])
      expect(await t.count()).toBe(0);
    expect(localStorage.getItem(OWNER_KEY)).toBeNull();
    expect(localStorage.getItem(CURSOR_KEY)).toBeNull();
    expect(useSessionStore.getState().sessions).toEqual([]);
    expect(useSessionStore.getState().loaded).toBe(true);
    // A fresh state for the active set, as on a first visit.
    const ex = useExerciseStore.getState();
    expect(ex.activeSetId).toBe(SET);
    expect(Object.keys(ex.setStates)).toEqual([SET]);
    expect(ex.currentExerciseId).toBe(EX);
    expect(useProgressStore.getState().bySet[SET] ?? {}).toEqual({});
    // The account is untouched.
    expect(remote.docs.size).toBeGreaterThan(0);
  });

  it('falls back to a bundled set when the active set was imported', async () => {
    await db.userSets.put(userSet('mine'));
    await useExerciseStore.getState().reloadUserSets();
    useExerciseStore.getState().loadSet('mine');
    expect(useExerciseStore.getState().activeSetId).toBe('mine');

    await removeLocalData();

    const ex = useExerciseStore.getState();
    expect(ex.activeSetId).toBe(SET);
    expect(ex.availableSets.some((s) => s.id === 'mine')).toBe(false);
    expect(
      JSON.parse(localStorage.getItem(SET_STATES_KEY)!),
    ).not.toHaveProperty('mine');
  });
});

describe('signing out', () => {
  it('keeps this browser’s data by default', async () => {
    await fillBrowser();
    await syncOnce(remote, UID);
    const signOut = vi.fn(async () => {});

    expect(await signOutWithOptions({ uid: UID, remote }, signOut)).toBe(true);

    expect(signOut).toHaveBeenCalledOnce();
    expect(await db.sessions.count()).toBe(1);
    expect(syncOwner()).toBe(UID);
  });

  it('uploads waiting changes, then removes this browser’s data', async () => {
    await syncOnce(remote, UID);
    const s = await fillBrowser(); // queued, not uploaded yet
    const signOut = vi.fn(async () => {});

    const done = await signOutWithOptions({ uid: UID, remote }, signOut, {
      removeLocalData: true,
    });

    expect(done).toBe(true);
    expect(remote.get('session', sessionSyncId(s))).toMatchObject({
      startTime: 10_000,
    });
    expect(remote.get('userSet', 'mine')).toMatchObject({ id: 'mine' });
    expect(await db.sessions.count()).toBe(0);
    expect(syncOwner()).toBeNull();
  });

  it('asks before losing changes that could not upload', async () => {
    await syncOnce(remote, UID);
    await fillBrowser();
    remote.write = async () => {
      throw Object.assign(new Error('offline'), { code: 'unavailable' });
    };
    const signOut = vi.fn(async () => {});
    const confirmUnsynced = vi.fn(async () => false);

    const done = await signOutWithOptions({ uid: UID, remote }, signOut, {
      removeLocalData: true,
      confirmUnsynced,
    });

    expect(done).toBe(false);
    expect(confirmUnsynced).toHaveBeenCalledWith(
      expect.any(Number) as number,
      'upload-failed',
    );
    expect(signOut).not.toHaveBeenCalled();
    expect(await db.sessions.count()).toBe(1);

    confirmUnsynced.mockResolvedValue(true);
    expect(
      await signOutWithOptions({ uid: UID, remote }, signOut, {
        removeLocalData: true,
        confirmUnsynced,
      }),
    ).toBe(true);
    expect(await db.sessions.count()).toBe(0);
  });

  it('says when the changes belong to another account', async () => {
    await fillBrowser();
    await syncOnce(new FakeRemote(), 'someone-else');
    await fillBrowser(); // queued for someone-else, never synced here
    const confirmUnsynced = vi.fn(async () => false);

    await signOutWithOptions({ uid: UID, remote }, async () => {}, {
      removeLocalData: true,
      confirmUnsynced,
    });

    expect(confirmUnsynced).toHaveBeenCalledWith(
      expect.any(Number) as number,
      'other-account',
    );
  });

  it('keeps everything if signing out fails', async () => {
    await fillBrowser();
    await syncOnce(remote, UID);
    await expect(
      signOutWithOptions(
        { uid: UID, remote },
        async () => {
          throw new Error('nope');
        },
        { removeLocalData: true },
      ),
    ).rejects.toThrow();
    expect(await db.sessions.count()).toBe(1);
    expect(syncOwner()).toBe(UID);
  });
});

describe('deleting the account’s data', () => {
  it('deletes every record, unlinks this browser and keeps its copy', async () => {
    await fillBrowser();
    await syncOnce(remote, UID);
    remote.inject('session', 'gone', null, 1); // a tombstone goes too
    const signOut = vi.fn(async () => {});

    const deleted = await deleteAccountAndSignOut(
      { uid: UID, remote },
      signOut,
    );

    expect(deleted).toBeGreaterThan(0);
    expect(remote.docs.size).toBe(0);
    expect(signOut).toHaveBeenCalledOnce();
    expect(await db.sessions.count()).toBe(1);
    expect(syncOwner()).toBeNull();
    expect(localStorage.getItem(CURSOR_KEY)).toBeNull();
    expect(await db.syncOutbox.count()).toBe(0);

    // Signing in again is a first sync: this browser's copy goes back up.
    await syncOnce(remote, UID);
    expect(remote.docs.size).toBeGreaterThan(0);
  });

  it('can remove this browser’s copy too', async () => {
    await fillBrowser();
    await syncOnce(remote, UID);

    await deleteAccountAndSignOut({ uid: UID, remote }, async () => {}, {
      removeLocalData: true,
    });

    expect(remote.docs.size).toBe(0);
    expect(await db.sessions.count()).toBe(0);
    expect(await db.userSets.count()).toBe(0);
  });

  it('changes nothing here if the delete fails', async () => {
    await fillBrowser();
    await syncOnce(remote, UID);
    remote.failDelete = true;
    const signOut = vi.fn(async () => {});

    await expect(
      deleteAccountAndSignOut({ uid: UID, remote }, signOut, {
        removeLocalData: true,
      }),
    ).rejects.toThrow();

    expect(signOut).not.toHaveBeenCalled();
    expect(await db.sessions.count()).toBe(1);
    expect(syncOwner()).toBe(UID);
  });

  it('leaves the link to another account alone', async () => {
    await syncOnce(remote, 'someone-else');
    await deleteAccountAndSignOut(
      { uid: UID, remote: new FakeRemote() },
      async () => {},
    );
    expect(syncOwner()).toBe('someone-else');
  });
});
