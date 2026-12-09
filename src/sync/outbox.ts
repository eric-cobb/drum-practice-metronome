// Changes waiting to upload for account sync (PLAN-account-sync.md). Every
// local write to synced data records an entry here, whether or not anyone is
// signed in: on first sign-in everything is uploaded anyway, but once an
// account exists, deletes made while signed out still need to reach it.
// Entries are keyed by record, so they never grow past one per record.

import { db } from '../db/schema';
import type { OutboxEntry, SyncKind } from '../types';
import { outboxRef } from './ids';

export function outboxEntry(
  kind: SyncKind,
  key: string,
  op: OutboxEntry['op'],
  at: number = Date.now(),
): OutboxEntry {
  return { ref: outboxRef(kind, key), kind, key, op, at };
}

/** Record pending changes. Safe inside a Dexie transaction that includes
 *  `db.syncOutbox`; failures are logged, never thrown, so sync bookkeeping
 *  can't break a local save. */
export async function enqueue(entries: OutboxEntry[]): Promise<void> {
  if (entries.length === 0) return;
  try {
    await db.syncOutbox.bulkPut(entries);
  } catch (err) {
    console.error('Could not record changes for sync.', err);
    return;
  }
  for (const listener of listeners) listener();
}

type Listener = () => void;
const listeners = new Set<Listener>();

/** Be told when changes are queued (the sync controller schedules a push).
 *  Inside a transaction this fires before it commits, so listeners should
 *  act after a delay, not synchronously. Returns an unsubscribe. */
export function onEnqueue(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const enqueueOne = (
  kind: SyncKind,
  key: string,
  op: OutboxEntry['op'] = 'put',
): Promise<void> => enqueue([outboxEntry(kind, key, op)]);
