import { cn } from './cn';

interface ProgressRingProps {
  value: number;
  total: number;
  size?: number;
  stroke?: number;
  className?: string;
}

/** Small completion ring (e.g. "3 of 8 exercises"). Decorative: the caller
 *  always shows the count as text beside it. The arc eases as it fills. */
export function ProgressRing({
  value,
  total,
  size = 18,
  stroke = 2.5,
  className,
}: ProgressRingProps) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = total > 0 ? Math.min(1, Math.max(0, value / total)) : 0;
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className={cn('-rotate-90 shrink-0', className)}
      aria-hidden
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="currentColor"
        strokeOpacity={0.15}
        strokeWidth={stroke}
      />
      <circle
        className="ring-progress"
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="var(--color-accent)"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - p)}
      />
    </svg>
  );
}
