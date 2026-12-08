// Conflict rules for account sync (PLAN-account-sync.md). Pure, so they're
// tested without Firebase; the sync engine applies them when it pulls.
//
// Progress marks merge in state/progress.ts (mergeMark), next to the rebuild
// that reads them.

import type { ManualBpm, SetState, UserSet } from '../types';

/** A record as stored in the account: deletes are kept as tombstones so they
 *  reach other devices. */
export type Synced<T> = T & { deleted?: boolean };

const stamp = (r: { updatedAt?: number } | undefined): number =>
  r?.updatedAt ?? 0;

/** Newest change wins, deletes included. Ties go to the local copy, so a pull
 *  never rewrites a record for nothing. Used for sessions (notes are their
 *  only editable field) and imported sets. */
export function newestWins<T extends { updatedAt?: number }>(
  local: Synced<T> | undefined,
  remote: Synced<T> | undefined,
): Synced<T> | undefined {
  if (!local) return remote;
  if (!remote) return local;
  return stamp(remote) > stamp(local) ? remote : local;
}

export const mergeSession = newestWins;
export const mergeUserSet = newestWins<UserSet>;

/** Per-set state: the newer copy's position, tempo and collapsed sections,
 *  with hand-set tempos merged per exercise (the later one wins), since you
 *  may have set different exercises' tempos on different devices. */
export function mergeSetState(
  local: SetState | undefined,
  remote: SetState | undefined,
): SetState | undefined {
  if (!local) return remote;
  if (!remote) return local;
  const newer = stamp(remote) > stamp(local) ? remote : local;
  const manualBpm: Record<string, ManualBpm> = { ...local.manualBpm };
  for (const [id, m] of Object.entries(remote.manualBpm ?? {})) {
    if (!manualBpm[id] || m.at > manualBpm[id].at) manualBpm[id] = m;
  }
  return {
    ...newer,
    manualBpm,
    updatedAt: Math.max(stamp(local), stamp(remote)),
  };
}
