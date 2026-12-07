import { useMemo, useState } from 'react';
import { TrendingDown, TrendingUp, Clock3 } from 'lucide-react';
import type { Session } from '../../types';
import {
  problemSpot,
  seriesFor,
  trackedItems,
  weeklyReport,
  type Trend,
} from '../../tracking/trends';
import { Card, cn } from '../ui';
import { TrendChart } from './TrendChart';
import { formatRelative, feel } from './format';

/** History → Timing (SPEC §14): a weekly report (improved / slipped / not
 *  practiced lately) and per-item trend charts for MIDI-tracked practice.
 *  Renders nothing until at least one session has been tracked. */
export function TimingProgress({ sessions, now }: { sessions: Session[]; now: number }) {
  const items = useMemo(() => trackedItems(sessions), [sessions]);
  const report = useMemo(() => weeklyReport(sessions, now), [sessions, now]);
  const [picked, setPicked] = useState<string | null>(null);
  if (items.length === 0) return null;

  // Default to the most recent item that has a trend to show (2+ sessions);
  // a lone dot is a poor first impression. Items are sorted newest first.
  const fallback = (items.find((i) => i.sessions >= 2) ?? items[0]).key;
  const key = picked && items.some((i) => i.key === picked) ? picked : fallback;
  return (
    <section className="flex flex-col gap-3" aria-label="Timing progress">
      <h2 className="text-[13px] font-medium text-fg">Timing progress</h2>
      <WeeklyCard report={report} now={now} />
      <ItemTrend sessions={sessions} items={items} itemKey={key} onPick={setPicked} now={now} />
    </section>
  );
}

function WeeklyCard({ report, now }: { report: ReturnType<typeof weeklyReport>; now: number }) {
  const { week } = report;
  return (
    <Card surface="card" className="flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-[10px] font-medium uppercase tracking-[0.08em] text-fg-tertiary">
          This week vs. the 4 weeks before
        </span>
        <span className="text-xs tabular-nums text-fg-secondary">
          {week.sessions} {week.sessions === 1 ? 'session' : 'sessions'} · {week.minutes} min
          {week.pocketPct !== null && ` · ${week.pocketPct}% in the pocket`}
        </span>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <TrendList
          title="Improved"
          icon={<TrendingUp size={14} strokeWidth={1.75} aria-hidden />}
          trends={report.improved}
          empty="Nothing yet — keep at it."
        />
        <TrendList
          title="Slipped"
          icon={<TrendingDown size={14} strokeWidth={1.75} aria-hidden />}
          trends={report.slipped}
          empty="No regressions."
        />
        <div className="flex flex-col gap-2">
          <ListHeader icon={<Clock3 size={14} strokeWidth={1.75} aria-hidden />} title="Not practiced lately" />
          {report.untouched.length === 0 ? (
            <p className="text-[11px] text-fg-muted">You&apos;re keeping everything warm.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {report.untouched.map((u) => (
                <li key={u.key} className="flex justify-between gap-2 text-xs">
                  <span className="truncate text-fg-secondary">{u.name}</span>
                  <span className="shrink-0 text-fg-muted">{formatRelative(u.lastAt, now)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <p className="text-[10px] text-fg-muted">
        Compares hit-weighted averages; an item needs 2+ tracked sessions in the earlier 4 weeks.
      </p>
    </Card>
  );
}

function ListHeader({ icon, title }: { icon: React.ReactNode; title: string }) {
  return (
    <span className="flex items-center gap-1.5 text-xs font-medium text-fg">
      {icon}
      {title}
    </span>
  );
}

function TrendList({
  title,
  icon,
  trends,
  empty,
}: {
  title: string;
  icon: React.ReactNode;
  trends: Trend[];
  empty: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <ListHeader icon={icon} title={title} />
      {trends.length === 0 ? (
        <p className="text-[11px] text-fg-muted">{empty}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {trends.slice(0, 5).map((t) => (
            <li key={t.key} className="flex flex-col gap-0.5">
              <span className="truncate text-xs text-fg-secondary">{t.name}</span>
              {t.notes.map((n) => (
                <span key={n} className="text-[11px] tabular-nums text-fg-tertiary">
                  {n}
                </span>
              ))}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ItemTrend({
  sessions,
  items,
  itemKey,
  onPick,
  now,
}: {
  sessions: Session[];
  items: ReturnType<typeof trackedItems>;
  itemKey: string;
  onPick: (k: string) => void;
  now: number;
}) {
  const series = useMemo(() => seriesFor(sessions, itemKey), [sessions, itemKey]);
  const spot = useMemo(() => problemSpot(sessions, itemKey, now), [sessions, itemKey, now]);
  const sdMax = Math.max(20, Math.ceil(Math.max(...series.map((p) => p.sdOffsetMs)) / 10) * 10);

  return (
    <Card surface="card" className="flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <select
          value={itemKey}
          onChange={(e) => onPick(e.target.value)}
          aria-label="Exercise to chart"
          className="surface-deep h-8 max-w-full rounded-lg px-2 text-xs text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          {items.map((i) => (
            <option key={i.key} value={i.key}>
              {i.name} ({i.sessions})
            </option>
          ))}
        </select>
        {spot && <span className="text-xs text-fg-secondary">{spot}</span>}
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <TrendChart
          title="In the pocket"
          hint="share within ±25 ms · higher is better"
          points={series.map((p) => ({ t: p.t, value: p.pocketPct, bpm: p.bpm }))}
          domain={[0, 100]}
          format={(v) => `${Math.round(v)}%`}
        />
        <TrendChart
          title="Consistency"
          hint="timing spread · lower is better"
          points={series.map((p) => ({ t: p.t, value: p.sdOffsetMs, bpm: p.bpm }))}
          domain={[0, sdMax]}
          format={(v) => `±${Math.round(v)} ms`}
        />
      </div>
      <details className="text-xs">
        <summary className="cursor-pointer text-fg-tertiary">Show as table</summary>
        <table className="mt-2 w-full tabular-nums">
          <thead>
            <tr className="text-left text-[10px] uppercase tracking-[0.06em] text-fg-tertiary">
              <th className="py-1 font-medium">Date</th>
              <th className="font-medium">BPM</th>
              <th className="font-medium">Pocket</th>
              <th className="font-medium">Spread</th>
              <th className="font-medium">Feel</th>
              <th className="font-medium">Accuracy</th>
            </tr>
          </thead>
          <tbody className="text-fg-secondary">
            {[...series].reverse().map((p) => (
              <tr key={p.t} className="border-t border-line">
                <td className="py-1">{new Date(p.t).toLocaleDateString()}</td>
                <td>{p.bpm}</td>
                <td>{p.pocketPct}%</td>
                <td>±{p.sdOffsetMs} ms</td>
                <td className={cn(Math.abs(p.meanOffsetMs) > 8 && 'text-fg')}>{feel(p.meanOffsetMs)}</td>
                <td>{p.accuracyPct === null ? '—' : `${p.accuracyPct}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </Card>
  );
}
