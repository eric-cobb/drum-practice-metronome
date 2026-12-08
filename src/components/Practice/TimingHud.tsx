import { useMidiStore } from '../../state/midi';
import { livePocketPct, useTrackingStore } from '../../tracking/tracker';
import { GOOD_MS, TIGHT_MS } from '../../tracking/matcher';
import { Card, cn } from '../ui';
import { useTweenedNumber } from '../../hooks/useTweenedNumber';

/** Half-width of the timing strip, ms. Hits beyond it pin to the edge. */
const RANGE_MS = 50;

/** Live MIDI scoring readout (SPEC §14): pocket %, push/drag, and a strip of
 *  the most recent hits against the grid (center = on the click). Shown while a
 *  kit is connected with scoring on; keeps the last run's numbers after Stop. */
export function TimingHud({ compact = false }: { compact?: boolean }) {
  const ready = useMidiStore((s) => s.status === 'ready' && s.trackingEnabled);
  const t = useTrackingStore();
  const pocketRaw = ready ? livePocketPct(t) : null;
  const shownPocket = useTweenedNumber(pocketRaw);
  if (!ready) return null;

  const pocket = pocketRaw;
  const hasData = t.timed > 0;
  const mean = Math.round(t.meanOffsetMs);
  const feel = !hasData
    ? '—'
    : Math.abs(mean) <= 3
      ? 'On the grid'
      : mean > 0
        ? `${mean} ms late`
        : `${-mean} ms early`;
  const feelHint = !hasData
    ? ''
    : Math.abs(mean) <= 3
      ? ''
      : mean > 0
        ? 'dragging'
        : 'rushing';

  return (
    <Card
      surface="deep"
      className={cn(
        'flex w-full flex-col gap-3 px-5 py-4',
        compact && 'max-w-xl',
      )}
      aria-label="Timing feedback from your kit"
    >
      <div className="flex items-end justify-between gap-4">
        <Readout
          label="In the pocket"
          value={
            pocket === null || shownPocket === null
              ? '—'
              : `${Math.round(shownPocket)}%`
          }
        />
        <Readout label="Feel" value={feel} hint={feelHint} align="center" />
        <Readout
          label={t.mode === 'pattern' ? 'Misses' : 'Hits'}
          value={String(t.mode === 'pattern' ? t.misses : t.timed)}
          align="end"
        />
      </div>
      <Strip recent={t.recent} seq={t.timed} />
      {!t.active && !hasData && (
        <p className="text-[11px] text-fg-muted">
          Kit connected — press play and your hits are scored against the click.
        </p>
      )}
    </Card>
  );
}

function Readout({
  label,
  value,
  hint,
  align = 'start',
}: {
  label: string;
  value: string;
  hint?: string;
  align?: 'start' | 'center' | 'end';
}) {
  return (
    <div
      className={cn(
        'flex flex-col gap-0.5',
        align === 'center' && 'items-center text-center',
        align === 'end' && 'items-end text-right',
      )}
    >
      <span className="text-xs font-medium text-fg-tertiary">{label}</span>
      <span className="text-2xl font-medium tabular-nums text-fg">{value}</span>
      {hint !== undefined && (
        <span className="h-3 text-[11px] text-fg-tertiary">{hint}</span>
      )}
    </div>
  );
}

const VERDICT_DOT: Record<string, string> = {
  tight: 'var(--hit-tight)',
  good: 'var(--hit-good)',
  off: 'var(--hit-off)',
};

/** `seq` is the running count of timed hits; `recent` holds the last few, so
 *  `seq - age` is a stable per-hit key (the newest dot pops in, the rest stay
 *  put instead of re-rendering). */
function Strip({
  recent,
  seq,
}: {
  recent: { offsetMs: number; verdict: string }[];
  seq: number;
}) {
  const pct = (ms: number) =>
    50 + (Math.max(-RANGE_MS, Math.min(RANGE_MS, ms)) / RANGE_MS) * 50;
  return (
    <div className="flex flex-col gap-1">
      <div
        className="relative h-7 overflow-hidden rounded-[8px] bg-fg/5"
        role="presentation"
      >
        {/* ±25 ms and ±10 ms zones */}
        <div
          className="absolute inset-y-0 bg-[color:var(--hit-good)] opacity-10"
          style={{ left: `${pct(-GOOD_MS)}%`, right: `${100 - pct(GOOD_MS)}%` }}
        />
        <div
          className="absolute inset-y-0 bg-[color:var(--hit-tight)] opacity-15"
          style={{
            left: `${pct(-TIGHT_MS)}%`,
            right: `${100 - pct(TIGHT_MS)}%`,
          }}
        />
        <div className="absolute inset-y-0 left-1/2 w-px bg-fg/40" />
        {recent.map((h, i) => {
          const age = recent.length - 1 - i; // 0 = newest
          return (
            <span
              key={seq - age}
              className={cn(
                'absolute top-1/2 rounded-full transition-[width,height,opacity] duration-200',
                age === 0 && 'dot-in',
              )}
              style={{
                left: `${pct(h.offsetMs)}%`,
                width: age === 0 ? 10 : 7,
                height: age === 0 ? 10 : 7,
                transform: 'translate(-50%, -50%)',
                background: VERDICT_DOT[h.verdict] ?? 'var(--hit-off)',
                opacity: Math.max(0.15, 1 - age * 0.06),
              }}
            />
          );
        })}
      </div>
      <div
        className="flex justify-between text-[10px] tabular-nums text-fg-muted"
        aria-hidden
      >
        <span>early −{RANGE_MS} ms</span>
        <span>on the click</span>
        <span>+{RANGE_MS} ms late</span>
      </div>
    </div>
  );
}
