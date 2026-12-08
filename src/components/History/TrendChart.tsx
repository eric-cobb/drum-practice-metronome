import { useEffect, useRef, useState } from 'react';

export interface TrendPoint {
  t: number;
  value: number;
  bpm: number;
}

interface TrendChartProps {
  title: string;
  /** e.g. "higher is better" — shown beside the title. */
  hint: string;
  points: TrendPoint[];
  domain: [number, number];
  format: (v: number) => string;
}

const H = 120;
const PAD = { top: 10, right: 12, bottom: 22, left: 36 };

const fmtDate = (t: number) =>
  new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** One measure over sessions: a single-series line with markers, a recessive
 *  3-line grid, and a hover crosshair + tooltip (dataviz: one axis per chart,
 *  single series needs no legend, text in text tokens). */
export function TrendChart({
  title,
  hint,
  points,
  domain,
  format,
}: TrendChartProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(480);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver((e) =>
      setW(Math.max(240, Math.round(e[0].contentRect.width))),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const [lo, hi] = domain;
  const innerW = w - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const x = (i: number) =>
    PAD.left +
    (points.length <= 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
  const y = (v: number) =>
    PAD.top +
    innerH -
    ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo || 1)) * innerH;
  const ticks = [lo, (lo + hi) / 2, hi];
  const path = points
    .map(
      (p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`,
    )
    .join(' ');

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * w;
    let best = 0;
    points.forEach((_, i) => {
      if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    });
    setHover(points.length ? best : null);
  };

  const hp = hover !== null ? points[hover] : null;

  return (
    <figure className="flex flex-col gap-1.5">
      <figcaption className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium text-fg">{title}</span>
        <span className="text-[10px] text-fg-muted">{hint}</span>
      </figcaption>
      <div ref={wrap} className="relative w-full">
        <svg
          width={w}
          height={H}
          viewBox={`0 0 ${w} ${H}`}
          role="img"
          aria-label={`${title}: ${points.map((p) => format(p.value)).join(', ')}`}
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
          className="block touch-none"
        >
          {ticks.map((tv) => (
            <g key={tv}>
              <line
                x1={PAD.left}
                x2={w - PAD.right}
                y1={y(tv)}
                y2={y(tv)}
                stroke="var(--border-visible)"
                strokeWidth={1}
              />
              <text
                x={PAD.left - 6}
                y={y(tv) + 3}
                textAnchor="end"
                fontSize={10}
                fill="var(--fg-muted)"
              >
                {format(tv)}
              </text>
            </g>
          ))}
          {points.length > 0 && (
            <>
              <text
                x={x(0)}
                y={H - 6}
                textAnchor={points.length > 1 ? 'start' : 'middle'}
                fontSize={10}
                fill="var(--fg-muted)"
              >
                {fmtDate(points[0].t)}
              </text>
              {points.length > 1 && (
                <text
                  x={x(points.length - 1)}
                  y={H - 6}
                  textAnchor="end"
                  fontSize={10}
                  fill="var(--fg-muted)"
                >
                  {fmtDate(points[points.length - 1].t)}
                </text>
              )}
            </>
          )}
          {hp && hover !== null && (
            <line
              x1={x(hover)}
              x2={x(hover)}
              y1={PAD.top}
              y2={PAD.top + innerH}
              stroke="var(--fg-muted)"
              strokeWidth={1}
              strokeDasharray="2 3"
            />
          )}
          <path
            d={path}
            fill="none"
            stroke="var(--color-accent)"
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {points.map((p, i) => (
            <circle
              key={p.t}
              cx={x(i)}
              cy={y(p.value)}
              r={hover === i ? 5 : 4}
              fill="var(--color-accent)"
              stroke="var(--sidebar-bg)"
              strokeWidth={2}
            />
          ))}
        </svg>
        {hp && hover !== null && (
          <div
            className="surface-popover pointer-events-none absolute z-10 rounded-[8px] px-2.5 py-1.5 text-[11px] tabular-nums"
            style={{
              left: Math.min(Math.max(x(hover), 60), w - 60),
              top: Math.max(0, y(hp.value) - 46),
              transform: 'translateX(-50%)',
            }}
          >
            <div className="font-medium text-fg">{format(hp.value)}</div>
            <div className="text-fg-tertiary">
              {fmtDate(hp.t)} · {hp.bpm} BPM
            </div>
          </div>
        )}
      </div>
    </figure>
  );
}
