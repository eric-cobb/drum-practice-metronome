// Stable identities for account sync (PLAN-account-sync.md).

import type { Session } from '../types';

/** A session's identity across devices. Built from the same fields the import
 *  dedupe uses (start time, mode, exercise) plus the set, so the same session
 *  on two devices (say, from importing one backup on both) maps to one record.
 *  URI-encoded so it's a valid Firestore document id (no `/`). */
export function sessionSyncId(
  s: Pick<Session, 'startTime' | 'mode' | 'exerciseSetId' | 'exerciseId'>,
): string {
  return encodeURIComponent(
    [s.startTime, s.mode, s.exerciseSetId ?? '', s.exerciseId ?? ''].join('|'),
  );
}

/** Outbox key for a record: `${kind}:${key}`. */
export const outboxRef = (kind: string, key: string): string =>
  `${kind}:${key}`;
