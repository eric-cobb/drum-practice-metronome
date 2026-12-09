import { useState } from 'react';
import { useConfirmStore } from '../state/confirm';
import { Button, Modal } from './ui';

/** Renders the single global confirm dialog (see state/confirm.ts). Mount once
 *  at the app root. Escape / backdrop / Cancel resolve to false. */
export function ConfirmHost() {
  const request = useConfirmStore((s) => s.request);
  if (!request) return null;
  // Keyed so the checkbox starts unticked for each dialog.
  return <ConfirmDialog key={request.id} />;
}

function ConfirmDialog() {
  const request = useConfirmStore((s) => s.request)!;
  const resolve = useConfirmStore((s) => s.resolve);
  const [checked, setChecked] = useState(false);
  const box = request.checkbox;
  const ticked = !!box && checked;
  const destructive = ticked
    ? (box.destructive ?? request.destructive)
    : request.destructive;
  const confirmLabel =
    (ticked ? box.confirmLabel : undefined) ??
    request.confirmLabel ??
    'Confirm';

  return (
    <Modal onClose={() => resolve(false)} label={request.title}>
      <div className="flex flex-col gap-3">
        <h3 className="text-[15px] font-medium text-fg">{request.title}</h3>
        {request.body && (
          <p className="text-sm text-fg-secondary">{request.body}</p>
        )}
        {box && (
          <label className="flex items-start gap-2 text-sm text-fg">
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
              className="mt-0.5 accent-[var(--color-accent)]"
            />
            <span>
              {box.label}
              {ticked && box.hint && (
                <span className="mt-1 block text-xs text-danger-text">
                  {box.hint}
                </span>
              )}
            </span>
          </label>
        )}
        <div className="mt-1 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={() => resolve(false)}>
            {request.cancelLabel ?? 'Cancel'}
          </Button>
          <Button
            variant={destructive ? 'destructive' : 'primary'}
            size="sm"
            onClick={() => resolve(true, checked)}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
