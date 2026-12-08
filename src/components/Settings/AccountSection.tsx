import { LoaderCircle } from 'lucide-react';
import { useAccountStore } from '../../state/account';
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

/** Settings → Account (PLAN-account-sync.md). Hidden in builds without a
 *  Firebase config, where the app is local-only. */
export function AccountSection() {
  const status = useAccountStore((s) => s.status);
  const user = useAccountStore((s) => s.user);
  const error = useAccountStore((s) => s.error);
  const signIn = useAccountStore((s) => s.signIn);
  const signOut = useAccountStore((s) => s.signOut);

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
              </div>
            </div>
            <Button variant="ghost" size="sm" onClick={() => void signOut()}>
              Sign out
            </Button>
          </>
        ) : (
          <>
            <p className="text-sm text-fg-secondary">
              Sign in to keep your practice history and progress with your
              Google account, across browsers and devices.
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
      {error && (
        <p role="alert" className="text-xs text-danger-text">
          {error}
        </p>
      )}
    </Section>
  );
}
