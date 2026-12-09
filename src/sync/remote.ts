// The account side of sync, as an interface so the engine can be tested with
// an in-memory fake (PLAN-account-sync.md). The Firestore implementation is
// in firestoreRemote.ts.

import type { SyncKind } from '../types';

/** Firestore collection per record kind, under users/{uid}/. */
export const COLLECTIONS: Record<SyncKind, string> = {
  session: 'sessions',
  setState: 'setStates',
  userSet: 'userSets',
  progressMark: 'progressMarks',
};

export const SYNC_KINDS = Object.keys(COLLECTIONS) as SyncKind[];

/** One record as written to the account. The record itself is a JSON string:
 *  Firestore can't store nested arrays (exercise patterns are bars of
 *  events) or undefined values, and the app never queries inside it. A
 *  delete is kept as a tombstone (`deleted`, no payload) so it reaches other
 *  devices. */
export interface RemoteWrite {
  kind: SyncKind;
  key: string;
  payload: string | null;
  deleted: boolean;
  /** When the change was made, on the device that made it (epoch ms). */
  updatedAt: number;
}

export interface RemoteDoc extends RemoteWrite {
  /** When the server stored it (epoch ms); the pull cursor. */
  serverUpdatedAt: number;
}

export interface Remote {
  write(writes: RemoteWrite[]): Promise<void>;
  /** Records of one kind the server stored at or after `since`. */
  readSince(kind: SyncKind, since: number): Promise<RemoteDoc[]>;
  /** Delete every record in the account, tombstones included (SPEC §15
   *  "Delete my synced data"). Resolves with how many were deleted. */
  deleteAll(): Promise<number>;
}
