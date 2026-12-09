import { useEffect, useState } from 'react';
import { CircleAlert, CircleCheck, CloudOff, LoaderCircle } from 'lucide-react';
import { useAccountStore } from '../../state/account';
import { askConfirm, askConfirmWithOption } from '../../state/confirm';
import type { UnsyncedReason } from '../../sync/accountData';
import { syncNow } from '../../sync/controller';
import { formatRelative } from '../History/format';
import { Avatar } from '../Account/Avatar';
import { Button } from '../ui';
import { Section } from './SettingsRow';

/** Google's "G" mark, for the sign-in button. */
function GoogleMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden>
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

/** "Synced 2m ago" and friends, refreshed every half minute. */
function SyncLine() {
  const sync = useAccountStore((s) => s.sync);
  const lastSyncedAt = useAccountStore((s) => s.lastSyncedAt);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => setNow(Date.now()), [lastSyncedAt]);

  const icon = { size: 13, strokeWidth: 1.75, 'aria-hidden': true } as const;
  switch (sync) {
    case 'syncing':
      return (
        <>
          <LoaderCircle {...icon} className="animate-spin" /> Syncing…
        </>
      );
    case 'synced':
      return (
        <>
          <CircleCheck {...icon} className="text-accent-text" /> Synced{' '}
          {lastSyncedAt ? formatRelative(lastSyncedAt, now) : ''}
        </>
      );
    case 'offline':
      return (
        <>
          <CloudOff {...icon} /> Offline. Changes will sync when you're back
          online.
        </>
      );
    case 'error':
    case 'other-account':
      return (
        <>
          <CircleAlert {...icon} className="text-danger-text" /> Not synced
        </>
      );
    default:
      return null;
  }
}

const REMOVE_LOCAL_LABEL = "Also remove this browser's practice data";
const REMOVE_LOCAL_HINT =
  'Sessions, MIDI hit logs, progress, imported sets and set positions are deleted from this browser. Settings stay.';

const confirmUnsynced = (pending: number, reason: UnsyncedReason) => {
  const changes = pending === 1 ? '1 change' : `${pending} changes`;
  const them = pending === 1 ? 'it' : 'them';
  return askConfirm({
    title: 'Remove unsynced changes?',
    body:
      reason === 'other-account'
        ? `This browser's practice history is linked to a different account, so it isn't in this one. Removing this browser's data now loses ${changes} that haven't reached that account either.`
        : `${changes} from this browser couldn't be uploaded to your account (you may be offline). Removing this browser's data now loses ${them}.`,
    confirmLabel: 'Remove anyway',
    destructive: true,
  });
};

async function confirmSignOut(): Promise<void> {
  const { confirmed, checked } = await askConfirmWithOption({
    title: 'Sign out?',
    body: 'Syncing stops. Your account keeps its copy of your practice data, and this browser keeps its copy unless you remove it.',
    confirmLabel: 'Sign out',
    checkbox: {
      label: REMOVE_LOCAL_LABEL,
      hint: REMOVE_LOCAL_HINT,
      confirmLabel: 'Sign out and remove',
      destructive: true,
    },
  });
  if (!confirmed) return;
  await useAccountStore
    .getState()
    .signOut({ removeLocalData: checked, confirmUnsynced });
}

async function confirmDelete(): Promise<void> {
  const { confirmed, checked } = await askConfirmWithOption({
    title: 'Delete your synced data?',
    body: "This permanently deletes the practice history, progress and imported sets stored in your account, then signs you out. It can't be undone. Other browsers you're signed in on keep their copies, so sign out there too. If you keep this browser's copy, signing in again uploads it again.",
    confirmLabel: 'Delete synced data',
    destructive: true,
    checkbox: {
      label: REMOVE_LOCAL_LABEL,
      hint: REMOVE_LOCAL_HINT,
      confirmLabel: 'Delete everywhere',
    },
  });
  if (!confirmed) return;
  await useAccountStore
    .getState()
    .deleteSyncedData({ removeLocalData: checked });
}

/** Settings → Account (PLAN-account-sync.md). Hidden in builds without a
 *  Firebase config, where the app is local-only. */
export function AccountSection() {
  const status = useAccountStore((s) => s.status);
  const user = useAccountStore((s) => s.user);
  const error = useAccountStore((s) => s.error);
  const sync = useAccountStore((s) => s.sync);
  const syncError = useAccountStore((s) => s.syncError);
  const signIn = useAccountStore((s) => s.signIn);
  const busy = useAccountStore((s) => s.busy);

  if (status === 'unavailable') return null;

  return (
    <Section title="Account">
      <div className="surface-card flex min-h-[44px] flex-col gap-3 rounded-[8px] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        {status === 'signed-in' && user ? (
          <>
            <div className="flex min-w-0 items-center gap-3">
              <Avatar user={user} size={36} />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-fg">
                  {user.name ?? user.email}
                </p>
                {user.name && user.email && (
                  <p className="truncate text-xs text-fg-muted">{user.email}</p>
                )}
                <p
                  className="mt-1 flex items-center gap-1.5 text-xs tabular-nums text-fg-secondary"
                  aria-live="polite"
                >
                  <SyncLine />
                </p>
              </div>
            </div>
            <div className="flex shrink-0 gap-1">
              {(sync === 'error' || sync === 'offline') && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void syncNow()}
                >
                  Sync now
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                disabled={busy !== null}
                onClick={() => void confirmSignOut()}
              >
                {busy === 'signing-out' && (
                  <LoaderCircle
                    size={14}
                    strokeWidth={1.5}
                    className="animate-spin"
                    aria-hidden
                  />
                )}
                Sign out
              </Button>
            </div>
          </>
        ) : (
          <>
            <p className="text-sm text-fg-secondary">
              Sign in to keep your practice history and progress with your
              Google account, across browsers and devices. What's already in
              this browser is added to your account.
            </p>
            <Button
              variant="secondary"
              size="md"
              className="shrink-0"
              disabled={status === 'signing-in' || status === 'loading'}
              onClick={() => void signIn()}
            >
              {status === 'signing-in' || status === 'loading' ? (
                <LoaderCircle
                  size={16}
                  strokeWidth={1.5}
                  className="animate-spin"
                  aria-hidden
                />
              ) : (
                <GoogleMark />
              )}
              Sign in with Google
            </Button>
          </>
        )}
      </div>
      {status === 'signed-in' && user && (
        <div className="flex flex-col gap-2 px-1 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-fg-muted">
            Delete everything stored in your account and sign out.
          </p>
          <Button
            variant="destructive"
            size="sm"
            className="shrink-0"
            disabled={busy !== null}
            onClick={() => void confirmDelete()}
          >
            {busy === 'deleting' && (
              <LoaderCircle
                size={14}
                strokeWidth={1.5}
                className="animate-spin"
                aria-hidden
              />
            )}
            Delete my synced data
          </Button>
        </div>
      )}
      {(error ?? (status === 'signed-in' ? syncError : null)) && (
        <p role="alert" className="text-xs text-danger-text">
          {error ?? syncError}
        </p>
      )}
    </Section>
  );
}
