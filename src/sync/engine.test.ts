// @vitest-environment jsdom
// The sync engine against an in-memory account. Records written straight to
// the fake play the part of another device.
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db/schema';
import { useExerciseStore } from '../state/exercises';
import { useProgressStore } from '../state/progress';
import { useSessionStore } from '../state/sessions';
import type { Session, SetState, SyncKind } from '../types';
import { OtherAccountError, syncOnce } from './engine';
import { sessionSyncId } from './ids';
import type { Remote, RemoteDoc, RemoteWrite } from './remote';

class FakeRemote implements Remote {
  docs = new Map<string, RemoteDoc>();
  clock = 1_000;
  writes: RemoteWrite[] = [];

  async write(writes: RemoteWrite[]) {
    for (const w of writes) {
      this.writes.push(w);
      this.docs.set(`${w.kind}/${w.key}`, {
        ...w,
        serverUpdatedAt: ++this.clock,
      });
    }
  }
  async readSince(kind: SyncKind, since: number) {
    return [...this.docs.values()].filter(
      (d) => d.kind === kind && d.serverUpdatedAt >= since,
    );
  }
  /** A change made on another device. */
  inject(
    kind: SyncKind,
    key: string,
    record: object | null,
    updatedAt: number,
  ) {
    void this.write([
      {
        kind,
        key,
        payload: record ? JSON.stringify(record) : null,
        deleted: record === null,
        updatedAt,
      },
    ]);
  }
  get(kind: SyncKind, key: string) {
    const d = this.docs.get(`${kind}/${key}`);
    return d?.payload ? JSON.parse(d.payload) : d;
  }
}

let SET = '';
let DEFAULT_BPM = 0;
let EX = '';

function session(startTime: number, over: Partial<Session> = {}): Session {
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
    ...over,
  };
}

const UID = 'user-1';
let remote: FakeRemote;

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
  DEFAULT_BPM = set.defaultBpm;
  EX = set.exercises[0].id;
  remote = new FakeRemote();
});

describe('first sync', () => {
  it('uploads everything in this browser and empties the outbox', async () => {
    const s = session(10_000);
    await db.sessions.add({ ...s, syncId: sessionSyncId(s), updatedAt: 5 });
    await db.syncOutbox.clear(); // as if saved before the outbox existed

    const result = await syncOnce(remote, UID);

    expect(remote.get('session', sessionSyncId(s))).toMatchObject({
      startTime: 10_000,
    });
    expect(remote.get('session', sessionSyncId(s)).id).toBeUndefined();
    expect(remote.get('setState', SET)).toMatchObject({ setId: SET });
    expect(result.pushed).toBeGreaterThanOrEqual(2);
    expect(await db.syncOutbox.count()).toBe(0);
  });

  it('refuses to mix this browser with a second account', async () => {
    await syncOnce(remote, UID);
    await expect(syncOnce(remote, 'someone-else')).rejects.toBeInstanceOf(
      OtherAccountError,
    );
  });
});

describe('pulling changes from another device', () => {
  it('adds new sessions and rebuilds progress', async () => {
    await syncOnce(remote, UID);
    const s = session(20_000, { endBpm: DEFAULT_BPM + 20 });
    remote.inject('session', sessionSyncId(s), s, 30);

    await syncOnce(remote, UID);

    const local = await db.sessions
      .where('syncId')
      .equals(sessionSyncId(s))
      .first();
    expect(local).toMatchObject({ startTime: 20_000, updatedAt: 30 });
    expect(useSessionStore.getState().sessions).toHaveLength(1);
    const row = await db.exerciseProgress.get(`${SET}:${EX}`);
    expect(row).toMatchObject({
      completed: true,
      bestBpm: DEFAULT_BPM + 20,
      totalSessions: 1,
    });
    // Pulling it didn't queue it to go back up.
    expect(await db.syncOutbox.count()).toBe(0);
  });

  it('keeps the newer notes on either side', async () => {
    const id = await useSessionStore.getState().saveSession(session(40_000));
    const key = sessionSyncId(session(40_000));
    await syncOnce(remote, UID);

    remote.inject(
      'session',
      key,
      { ...session(40_000), notes: 'remote' },
      Date.now() + 1_000,
    );
    await syncOnce(remote, UID);
    expect((await db.sessions.get(id))?.notes).toBe('remote');

    remote.inject('session', key, { ...session(40_000), notes: 'stale' }, 1);
    await syncOnce(remote, UID);
    expect((await db.sessions.get(id))?.notes).toBe('remote');
  });

  it('applies deletes, and keeps a local delete from being undone', async () => {
    const store = useSessionStore.getState();
    const a = await store.saveSession(session(50_000));
    const b = await store.saveSession(session(60_000));
    await syncOnce(remote, UID);

    // Deleted on another device.
    remote.inject(
      'session',
      sessionSyncId(session(50_000)),
      null,
      Date.now() + 1_000,
    );
    // Deleted here, then a pull happens before the push.
    await store.remove(b);
    await syncOnce(remote, UID);

    expect(await db.sessions.get(a)).toBeUndefined();
    expect(await db.sessions.count()).toBe(0);
    expect(
      remote.docs.get(`session/${sessionSyncId(session(60_000))}`)?.deleted,
    ).toBe(true);
  });

  it('merges per-set state without queuing it again', async () => {
    await syncOnce(remote, UID);
    const local = useExerciseStore.getState().setStates[SET];
    const remoteState: SetState = {
      ...local,
      currentBpm: 123,
      manualBpm: { [EX]: { bpm: 77, at: Date.now() + 5 } },
      updatedAt: Date.now() + 10_000,
    };
    remote.inject('setState', SET, remoteState, remoteState.updatedAt!);

    await syncOnce(remote, UID);

    const merged = useExerciseStore.getState().setStates[SET];
    expect(merged.currentBpm).toBe(123);
    expect(merged.manualBpm?.[EX].bpm).toBe(77);
    const stored = JSON.parse(localStorage.getItem('metronome-set-states')!);
    expect(stored[SET].currentBpm).toBe(123);
    expect(await db.syncOutbox.count()).toBe(0);
  });

  it('applies a reset from another device to progress', async () => {
    await useSessionStore.getState().saveSession(session(70_000));
    await useProgressStore.getState().record(session(70_000), DEFAULT_BPM);
    await syncOnce(remote, UID);

    const at = Date.now() + 1_000;
    remote.inject(
      'progressMark',
      `reset:${SET}`,
      { key: `reset:${SET}`, type: 'reset', setId: SET, at },
      at,
    );
    await syncOnce(remote, UID);

    expect(await db.exerciseProgress.where('setId').equals(SET).count()).toBe(
      0,
    );
  });
});

describe('pushing', () => {
  it('keeps an entry that changed again while it was being sent', async () => {
    await syncOnce(remote, UID);
    const id = await useSessionStore.getState().saveSession(session(80_000));
    const original = remote.write.bind(remote);
    remote.write = async (writes) => {
      await original(writes);
      await useSessionStore.getState().updateNotes(id, 'edited mid-push');
    };
    await syncOnce(remote, UID);
    expect(await db.syncOutbox.count()).toBe(1);

    remote.write = original;
    await syncOnce(remote, UID);
    expect(remote.get('session', sessionSyncId(session(80_000))).notes).toBe(
      'edited mid-push',
    );
    expect(await db.syncOutbox.count()).toBe(0);
  });
});

describe('local deletes', () => {
  it('drop the session out of progress here too', async () => {
    const store = useSessionStore.getState();
    const id = await store.saveSession(session(90_000));
    await useProgressStore.getState().record(session(90_000), DEFAULT_BPM);
    expect(await db.exerciseProgress.get(`${SET}:${EX}`)).toBeDefined();

    await store.remove(id);

    expect(await db.exerciseProgress.get(`${SET}:${EX}`)).toBeUndefined();
  });
});
