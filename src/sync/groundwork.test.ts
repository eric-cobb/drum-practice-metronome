// @vitest-environment jsdom
// Account-sync groundwork against (fake) IndexedDB: the outbox entries local
// writes leave behind, the v5 upgrade, and the progress-mark migration.
import Dexie from 'dexie';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, MetronomeDB } from '../db/schema';
import { useSessionStore } from '../state/sessions';
import {
  applySession,
  completeMarkKey,
  migrateProgressMarks,
  rebuildProgress,
  resetMarkKey,
  useProgressStore,
} from '../state/progress';
import { sessionSyncId } from './ids';
import type { Session } from '../types';

function session(startTime: number, over: Partial<Session> = {}): Session {
  return {
    startTime,
    endTime: startTime + 60_000,
    durationSeconds: 60,
    mode: 'exercise',
    exerciseName: '',
    exerciseSetId: 'set',
    exerciseId: 'a',
    startBpm: 80,
    endBpm: 80,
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

const outbox = async () =>
  (await db.syncOutbox.toArray()).map((e) => `${e.op} ${e.ref}`).sort();

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  localStorage.clear();
  useSessionStore.setState({ sessions: [], loaded: false });
  useProgressStore.setState({ bySet: {} });
});

describe('session writes', () => {
  it('give sessions a sync id and queue puts and deletes', async () => {
    const store = useSessionStore.getState();
    const id = await store.saveSession(session(1_000));
    const syncId = sessionSyncId(session(1_000));
    const row = await db.sessions.get(id);
    expect(row?.syncId).toBe(syncId);
    expect(row?.updatedAt).toBeGreaterThan(0);
    expect(await outbox()).toEqual([`put session:${syncId}`]);

    await store.updateNotes(id, 'felt good');
    expect((await db.sessions.get(id))?.notes).toBe('felt good');
    expect(await outbox()).toEqual([`put session:${syncId}`]);

    await store.remove(id);
    expect(await outbox()).toEqual([`delete session:${syncId}`]);
  });

  it('queue imported sessions, and deletes for ones a full replace drops', async () => {
    const store = useSessionStore.getState();
    await store.saveSession(session(1_000));
    await db.syncOutbox.clear();

    await store.importSessions([session(2_000), session(1_000)], false);
    expect(await outbox()).toEqual([
      `put session:${sessionSyncId(session(2_000))}`,
    ]);

    await db.syncOutbox.clear();
    await store.importSessions([session(3_000)], true);
    expect(await outbox()).toEqual(
      [
        `delete session:${sessionSyncId(session(1_000))}`,
        `delete session:${sessionSyncId(session(2_000))}`,
        `put session:${sessionSyncId(session(3_000))}`,
      ].sort(),
    );
  });
});

describe('progress marks', () => {
  it('records manual completions and resets', async () => {
    const progress = useProgressStore.getState();
    await progress.markCompleted('set', 'a', 70);
    await progress.markCompleted('set', 'a', 65);
    const mark = await db.progressMarks.get(completeMarkKey('set', 'a'));
    expect(mark).toMatchObject({ type: 'complete', bpm: 70 });

    await progress.reset('set');
    expect(await db.progressMarks.get(resetMarkKey('set'))).toMatchObject({
      type: 'reset',
    });
    // After a reset, a new mark doesn't inherit the old tempo.
    await new Promise((r) => setTimeout(r, 2));
    await progress.markCompleted('set', 'a', 62);
    expect(
      await db.progressMarks.get(completeMarkKey('set', 'a')),
    ).toMatchObject({ bpm: 62 });
    expect(await outbox()).toEqual(
      [
        `put progressMark:${completeMarkKey('set', 'a')}`,
        `put progressMark:${resetMarkKey('set')}`,
      ].sort(),
    );
  });

  it('migrates old progress once, so a rebuild reproduces it', async () => {
    const sessions = [session(1_000), session(200_000, { endBpm: 90 })];
    await db.sessions.bulkAdd(sessions);
    // Progress as the app recorded it, plus a "Mark as completed" on b.
    let a = null;
    for (const s of sessions) a = applySession(a, s, 60, s.endTime);
    await db.exerciseProgress.bulkPut([
      a!,
      {
        id: 'set:b',
        setId: 'set',
        exerciseId: 'b',
        completed: true,
        bestBpm: 75,
        totalReps: 0,
        totalSessions: 0,
        firstCompletedAt: 500,
        lastPracticedAt: 500,
      },
    ]);

    await migrateProgressMarks([{ id: 'set', defaultBpm: 60 }]);
    const marks = await db.progressMarks.toArray();
    expect(marks.map((m) => m.key)).toEqual([completeMarkKey('set', 'b')]);
    const rebuilt = rebuildProgress(
      'set',
      60,
      await db.sessions.toArray(),
      marks,
    );
    expect(rebuilt.a).toEqual(a);
    expect(rebuilt.b).toMatchObject({ completed: true, bestBpm: 75 });

    // Runs once per set.
    await db.progressMarks.clear();
    await migrateProgressMarks([{ id: 'set', defaultBpm: 60 }]);
    expect(await db.progressMarks.count()).toBe(0);
  });
});

describe('v5 upgrade', () => {
  it('backfills sync ids on existing sessions', async () => {
    const name = 'UpgradeTest';
    const v4 = new Dexie(name);
    v4.version(4).stores({
      sessions: '++id, startTime, mode, exerciseSetId, exerciseId',
      exerciseProgress: 'id, setId, completed, lastPracticedAt',
      userSets: 'id, importedAt',
      hitLogs: 'sessionId',
    });
    const old = session(1_000);
    await v4.table('sessions').add(old);
    v4.close();

    const upgraded = new MetronomeDB(name);
    const [row] = await upgraded.sessions.toArray();
    expect(row.syncId).toBe(sessionSyncId(old));
    expect(row.updatedAt).toBe(old.endTime);
    expect(
      await upgraded.sessions.where('syncId').equals(row.syncId!).count(),
    ).toBe(1);
    upgraded.close();
    await Dexie.delete(name);
  });
});
