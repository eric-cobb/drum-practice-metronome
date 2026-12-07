import type { ReactNode } from 'react';

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-[10px] font-medium uppercase tracking-[0.06em] text-fg-tertiary">
        {title}
      </h2>
      <div className="flex flex-col gap-3">{children}</div>
    </section>
  );
}

/** A settings row (DESIGN-v2 §6): card surface, label left, control right. When
 *  `label` is omitted the child is a self-labeled control (Toggle/Stepper) and
 *  fills the row. */
export function Row({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div className="surface-card flex min-h-[44px] items-center rounded-[10px] px-4 py-2">
      {label ? (
        <div className="flex w-full items-center justify-between gap-3">
          <span className="text-sm text-fg">{label}</span>
          <div className="shrink-0">{children}</div>
        </div>
      ) : (
        <div className="w-full">{children}</div>
      )}
    </div>
  );
}

