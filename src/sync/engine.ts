// The sync engine (PLAN-account-sync.md): one pass pulls what changed in the
// account since last time and merges it into this browser, then pushes this
// browser's queued changes (the outbox). The account is reached through the
// Remote interface, so this runs against an in-memory fake in tests.
//
// IndexedDB and localStorage stay the working copy; this only copies
// records between them and the account.

import { db } from '../db/schema';
import { readLocal, removeLocal, writeLocal } from '../storage';
import { readStoredSetStates, useExerciseStore } from '../state/exercises';
import { mergeMark, rebuildSetProgress } from '../state/progress';
import { useSessionStore } from '../state/sessions';
import type {
  OutboxEntry,
  ProgressMark,
  Session,
  SetState,
  SyncKind,
  UserSet,
} from '../types';
import { mergeSetState, newestWins } from './merge';
import { outboxEntry } from './outbox';
import {
  SYNC_KINDS,
  type Remote,
  type RemoteDoc,
  type RemoteWrite,
} from './remote';

/** The account this browser's data belongs to, once it has synced. */
const OWNER_KEY = 'metronome-sync-owner';
/** Per-kind pull cursors (server time of the newest record seen). */
const CURSOR_KEY = 'metronome-sync-cursor';

export class OtherAccountError extends Error {
  constructor() {
    super("This browser's history is linked to a different account.");
  }
}

type Cursors = Partial<Record<SyncKind, number>>;

function readCursors(uid: string): Cursors {
  try {
    const parsed = JSON.parse(readLocal(CURSOR_KEY) ?? 'null') as {
      uid?: string;
      cursors?: Cursors;
    } | null;
    return parsed?.uid === uid ? (parsed.cursors ?? {}) : {};
  } catch {
    return {};
  }
}

function writeCursors(uid: string, cursors: Cursors): void {
  writeLocal(CURSOR_KEY, JSON.stringify({ uid, cursors }));
}

export const syncOwner = (): string | null => readLocal(OWNER_KEY) || null;

/** Forget which account this browser synced with: the owner, the pull
 *  cursors, and changes still waiting to upload. The next sign-in, with any
 *  account, is a first sync again. */
export async function unlinkBrowser(): Promise<void> {
  removeLocal(OWNER_KEY);
  removeLocal(CURSOR_KEY);
  await db.syncOutbox.clear();
}

/** Delete everything in `uid`'s account (SPEC §15). If this browser is linked
 *  to that account it's unlinked too, so it doesn't count as synced with an
 *  account that no longer has its data; its own copy is left alone. */
export async function deleteAccountData(
  remote: Remote,
  uid: string,
): Promise<number> {
  const deleted = await remote.deleteAll();
  if (syncOwner() === uid) await unlinkBrowser();
  return deleted;
}

export interface SyncResult {
  pulled: number;
  pushed: number;
}

/** One full sync pass for `uid`. Throws OtherAccountError if this browser
 *  already synced with another account. */
export async function syncOnce(
  remote: Remote,
  uid: string,
): Promise<SyncResult> {
  const owner = syncOwner();
  if (owner && owner !== uid) throw new OtherAccountError();
  // First sync on this browser: everything here goes up, not just changes
  // queued since phase 1 (the queue only starts at that upgrade).
  if (!owner) await queueEverything();

  const cursors = readCursors(uid);
  const pulled = await pull(remote, cursors);
  const pushed = await push(remote);
  writeCursors(uid, cursors);
  writeLocal(OWNER_KEY, uid);
  return { pulled, pushed };
}

// --- Pull ----------------------------------------------------------------------

async function pull(remote: Remote, cursors: Cursors): Promise<number> {
  const pending = new Map(
    (await db.syncOutbox.toArray()).map((e) => [e.ref, e]),
  );
  const docsByKind = await Promise.all(
    SYNC_KINDS.map((kind) => remote.readSince(kind, cursors[kind] ?? 0)),
  );

  const affectedSets = new Set<string>();
  let changed = 0;
  let sessionsChanged = false;
  let userSetsChanged = false;

  for (const docs of docsByKind) {
    for (const doc of docs) {
      cursors[doc.kind] = Math.max(cursors[doc.kind] ?? 0, doc.serverUpdatedAt);
      const pendingDelete =
        pending.get(outboxEntry(doc.kind, doc.key, 'delete').ref)?.op ===
        'delete';
      let applied = false;
      switch (doc.kind) {
        case 'session':
          applied = await applySession(doc, pendingDelete, affectedSets);
          sessionsChanged ||= applied;
          break;
        case 'userSet':
          applied = await applyUserSet(doc, pendingDelete);
          userSetsChanged ||= applied;
          break;
        case 'progressMark':
          applied = await applyMark(doc, affectedSets);
          break;
        case 'setState':
          break; // batched below
      }
      if (applied) changed += 1;
    }
  }

  const setStateDocs = docsByKind.flat().filter((d) => d.kind === 'setState');
  if (setStateDocs.length > 0) changed += applySetStates(setStateDocs);

  if (userSetsChanged) await useExerciseStore.getState().reloadUserSets();
  if (sessionsChanged) await useSessionStore.getState().load();
  for (const setId of affectedSets) {
    const set = useExerciseStore.getState().getSet(setId);
    if (set) await rebuildSetProgress(setId, set.defaultBpm);
  }
  return changed;
}

const parse = <T>(doc: RemoteDoc): T | null => {
  if (doc.deleted || doc.payload === null) return null;
  try {
    return JSON.parse(doc.payload) as T;
  } catch {
    console.error(`Skipping unreadable synced ${doc.kind} "${doc.key}".`);
    return null;
  }
};

async function applySession(
  doc: RemoteDoc,
  pendingDelete: boolean,
  affectedSets: Set<string>,
): Promise<boolean> {
  const local = await db.sessions.where('syncId').equals(doc.key).first();
  const remote = parse<Session>(doc);
  if (doc.deleted) {
    if (!local || (local.updatedAt ?? 0) > doc.updatedAt) return false;
    await db.transaction('rw', db.sessions, db.hitLogs, async () => {
      await db.sessions.delete(local.id!);
      await db.hitLogs.delete(local.id!);
    });
    if (local.exerciseSetId) affectedSets.add(local.exerciseSetId);
    return true;
  }
  if (!remote) return false;
  // Deleted here but not uploaded yet: the delete goes up next.
  if (!local && pendingDelete) return false;
  const row: Session = { ...remote, syncId: doc.key, updatedAt: doc.updatedAt };
  delete row.id;
  if (local) {
    if (newestWins(local, row) === local) return false;
    await db.sessions.put({ ...row, id: local.id });
  } else {
    await db.sessions.add(row);
  }
  if (row.exerciseSetId) affectedSets.add(row.exerciseSetId);
  return true;
}

async function applyUserSet(
  doc: RemoteDoc,
  pendingDelete: boolean,
): Promise<boolean> {
  const local = await db.userSets.get(doc.key);
  if (doc.deleted) {
    if (!local || (local.updatedAt ?? 0) > doc.updatedAt) return false;
    await db.userSets.delete(doc.key);
    return true;
  }
  const remote = parse<UserSet>(doc);
  if (!remote || (!local && pendingDelete)) return false;
  const row: UserSet = { ...remote, id: doc.key, updatedAt: doc.updatedAt };
  if (local && newestWins(local, row) === local) return false;
  await db.userSets.put(row);
  return true;
}

async function applyMark(
  doc: RemoteDoc,
  affectedSets: Set<string>,
): Promise<boolean> {
  const remote = parse<ProgressMark>(doc);
  if (!remote) return false;
  const local = await db.progressMarks.get(doc.key);
  const merged = local ? mergeMark(local, remote) : remote;
  if (local && JSON.stringify(merged) === JSON.stringify(local)) return false;
  await db.progressMarks.put({ ...merged, key: doc.key });
  affectedSets.add(merged.setId);
  return true;
}

function applySetStates(docs: RemoteDoc[]): number {
  const states = { ...useExerciseStore.getState().setStates };
  let changed = 0;
  for (const doc of docs) {
    const remote = parse<SetState>(doc);
    if (!remote) continue;
    const local = states[doc.key];
    const merged = mergeSetState(local, {
      ...remote,
      setId: doc.key,
      updatedAt: doc.updatedAt,
    })!;
    if (JSON.stringify(merged) === JSON.stringify(local)) continue;
    states[doc.key] = merged;
    changed += 1;
  }
  if (changed > 0) useExerciseStore.getState().applySyncedSetStates(states);
  return changed;
}

// --- Push ----------------------------------------------------------------------

async function push(remote: Remote): Promise<number> {
  const entries = await db.syncOutbox.toArray();
  if (entries.length === 0) return 0;
  const setStates = readStoredSetStates();
  const writes: RemoteWrite[] = [];
  for (const e of entries) {
    const w = await toWrite(e, setStates);
    if (w) writes.push(w);
  }
  await remote.write(writes);
  // Clear what was sent, unless it changed again while sending.
  await db.transaction('rw', db.syncOutbox, async () => {
    for (const e of entries) {
      const now = await db.syncOutbox.get(e.ref);
      if (now && now.at === e.at && now.op === e.op)
        await db.syncOutbox.delete(e.ref);
    }
  });
  return writes.length;
}

const tombstone = (e: OutboxEntry): RemoteWrite => ({
  kind: e.kind,
  key: e.key,
  payload: null,
  deleted: true,
  updatedAt: e.at,
});

async function toWrite(
  e: OutboxEntry,
  setStates: Record<string, SetState>,
): Promise<RemoteWrite | null> {
  if (e.op === 'delete') return tombstone(e);
  const put = (record: object, updatedAt: number | undefined): RemoteWrite => ({
    kind: e.kind,
    key: e.key,
    payload: JSON.stringify(record),
    deleted: false,
    updatedAt: updatedAt ?? e.at,
  });
  switch (e.kind) {
    case 'session': {
      const row = await db.sessions.where('syncId').equals(e.key).first();
      if (!row) return null;
      const { id: _id, ...rest } = row;
      void _id;
      return put(rest, row.updatedAt);
    }
    case 'setState': {
      const st = setStates[e.key];
      return st ? put(st, st.updatedAt) : null;
    }
    case 'userSet': {
      const row = await db.userSets.get(e.key);
      return row ? put(row, row.updatedAt) : null;
    }
    case 'progressMark': {
      const row = await db.progressMarks.get(e.key);
      return row ? put(row, row.at) : null;
    }
  }
}

// --- First sync ------------------------------------------------------------------

/** Queue every synced record in this browser (first sync for an account). */
async function queueEverything(): Promise<void> {
  const [sessions, userSets, marks] = await Promise.all([
    db.sessions.toArray(),
    db.userSets.toArray(),
    db.progressMarks.toArray(),
  ]);
  const at = Date.now();
  const entries: OutboxEntry[] = [
    ...sessions
      .filter((s) => s.syncId)
      .map((s) => outboxEntry('session', s.syncId!, 'put', at)),
    ...Object.keys(readStoredSetStates()).map((id) =>
      outboxEntry('setState', id, 'put', at),
    ),
    ...userSets.map((u) => outboxEntry('userSet', u.id, 'put', at)),
    ...marks.map((m) => outboxEntry('progressMark', m.key, 'put', at)),
  ];
  // Keep queued deletes; add puts for everything else.
  const queued = new Set((await db.syncOutbox.toArray()).map((e) => e.ref));
  await db.syncOutbox.bulkPut(entries.filter((e) => !queued.has(e.ref)));
}
