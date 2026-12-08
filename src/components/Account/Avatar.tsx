import { useState } from 'react';
import type { AccountUser } from '../../state/account';
import { cn } from '../ui/cn';

/** The account photo, or the first letter of the name on a tint when there's
 *  no photo or it fails to load. */
export function Avatar({
  user,
  size,
  className,
}: {
  user: AccountUser;
  size: number;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const initial = (user.name ?? user.email ?? '?').trim().charAt(0);
  const style = { width: size, height: size };
  if (user.photoURL && !failed) {
    return (
      <img
        src={user.photoURL}
        alt=""
        style={style}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={cn('shrink-0 rounded-full object-cover', className)}
        draggable={false}
      />
    );
  }
  return (
    <span
      aria-hidden
      style={{ ...style, fontSize: size * 0.45 }}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full bg-accent/15 font-semibold uppercase text-accent',
        className,
      )}
    >
      {initial}
    </span>
  );
}
