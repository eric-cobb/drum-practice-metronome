// The account data controls in Settings → Account (SPEC §15): signing out with
// the option to remove this browser's data, and deleting everything in the
// account. Run with sync paused (controller.withSyncPaused), so no sync pass
// writes in between. Sign-out is passed in, so these run in tests without
// Firebase.

import { db } from '../db/schema';
import { deleteAccountData, OtherAccountError, syncOnce } from './engine';
import { removeLocalData } from './localData';
import type { Remote } from './remote';

export interface SyncedAccount {
  uid: string;
  remote: Remote;
}

/** Why changes are still waiting: this browser is linked to another account
 *  (they never sync to this one), or the upload failed (offline, say). */
export type UnsyncedReason = 'other-account' | 'upload-failed';

export interface SignOutOptions {
  /** Also remove this browser's synced data (default: keep it). */
  removeLocalData?: boolean;
  /** Asked when removing would lose changes that couldn't be uploaded;
   *  resolve true to remove anyway. Default: don't. */
  confirmUnsynced?: (
    pending: number,
    reason: UnsyncedReason,
  ) => Promise<boolean>;
}

/** Sign out, removing this browser's data if asked. Before removing, one last
 *  sync pass uploads waiting changes. Resolves false if cancelled at the
 *  unsynced-changes question; nothing changes then. */
export async function signOutWithOptions(
  account: SyncedAccount | null,
  signOut: () => Promise<void>,
  options: SignOutOptions = {},
): Promise<boolean> {
  if (options.removeLocalData) {
    let reason: UnsyncedReason = 'upload-failed';
    if (account) {
      try {
        await syncOnce(account.remote, account.uid);
      } catch (err) {
        if (err instanceof OtherAccountError) reason = 'other-account';
        // Otherwise offline or failed: what's left is counted below.
      }
    }
    const pending = await db.syncOutbox.count();
    if (pending > 0) {
      const ok = (await options.confirmUnsynced?.(pending, reason)) ?? false;
      if (!ok) return false;
    }
  }
  await signOut();
  if (options.removeLocalData) await removeLocalData();
  return true;
}

/** Delete every record in the account, then sign out, removing this browser's
 *  data too if asked. If kept, it stays but is no longer linked to the
 *  account (engine.deleteAccountData). Throws if the delete fails; nothing
 *  local changes then. */
export async function deleteAccountAndSignOut(
  account: SyncedAccount,
  signOut: () => Promise<void>,
  options: { removeLocalData?: boolean } = {},
): Promise<number> {
  const deleted = await deleteAccountData(account.remote, account.uid);
  if (options.removeLocalData) await removeLocalData();
  await signOut();
  return deleted;
}
