import { MessageSquare } from 'lucide-react';
import { useUiStore } from '../../state/ui';
import { cn } from '../ui/cn';
import { DESTINATIONS } from './destinations';
import { FEEDBACK_URL } from '../../feedback';
import { useAccountStore } from '../../state/account';
import { Avatar } from '../Account/Avatar';

/** Desktop left sidebar (DESIGN-v2 §6 "Sidebar"): 64px wide, darkest surface,
 *  a 6px accent strip at the very top, a logo mark, then the four destinations.
 *  The active destination gets a 3px accent bar on its left edge, an accent
 *  tint, and the nav-active text/icon color. */
export function Sidebar() {
  const activeView = useUiStore((s) => s.activeView);
  const setView = useUiStore((s) => s.setView);
  const user = useAccountStore((s) =>
    s.status === 'signed-in' ? s.user : null,
  );

  return (
    <nav
      aria-label="Primary"
      data-tour="sidebar"
      className="hidden w-16 shrink-0 flex-col border-r md:flex"
      style={{
        background: 'var(--sidebar-bg)',
        borderColor: 'var(--sidebar-border)',
      }}
    >
      {/* Logo mark — the InThePocket play-circle (brand mark). */}
      <div className="flex h-[4.5rem] items-center justify-center">
        <img
          src="/favicon.png"
          alt="InThePocket"
          className="h-8 w-auto"
          draggable={false}
        />
      </div>

      <ul className="flex flex-col items-center gap-1">
        {DESTINATIONS.map(({ id, label, icon: Icon }) => {
          const active = activeView === id;
          return (
            <li key={id}>
              <button
                type="button"
                onClick={() => setView(id)}
                aria-current={active ? 'page' : undefined}
                title={label}
                className={cn(
                  'relative flex h-[3.4rem] w-[3.1rem] flex-col items-center justify-center gap-1 rounded-[8px]',
                  'transition-colors duration-[120ms]',
                  'focus:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                  active
                    ? 'bg-fg/[0.07] text-[color:var(--color-nav-active)]'
                    : 'text-fg-muted hover:bg-fg/[0.04] hover:text-fg-secondary',
                )}
              >
                <Icon size={20} strokeWidth={1.5} aria-hidden />
                <span className="text-[0.55rem] font-medium">{label}</span>
              </button>
            </li>
          );
        })}
      </ul>

      {/* Signed-in account: a small avatar above Feedback, opening Settings. */}
      {user && (
        <button
          type="button"
          onClick={() => setView('settings')}
          title={`Signed in as ${user.name ?? user.email ?? 'you'}`}
          aria-label="Account settings"
          className="mx-auto mt-auto flex h-11 w-11 items-center justify-center rounded-full transition-colors hover:bg-fg/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <Avatar user={user} size={28} />
        </button>
      )}

      {/* Feedback — pinned to the bottom (mt-auto). An external link (opens the
          Google Form in a new tab), so it's an anchor rather than a view button. */}
      <a
        href={FEEDBACK_URL}
        target="_blank"
        rel="noopener noreferrer"
        title="Send feedback"
        className={cn(
          !user && 'mt-auto',
          'flex h-16 w-16 flex-col items-center justify-center gap-1',
          'text-fg-muted transition-[background-color] duration-[120ms]',
          'hover:bg-fg/5 hover:text-fg-secondary',
          'focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset',
        )}
      >
        <MessageSquare size={20} strokeWidth={1.5} aria-hidden />
        <span className="text-[9px] font-medium tracking-[0.02em]">
          Feedback
        </span>
      </a>
    </nav>
  );
}
