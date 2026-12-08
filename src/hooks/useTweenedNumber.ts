import { useEffect, useRef, useState } from 'react';

const reduced = () =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** Ease a displayed number toward `target` over `ms` (ease-out), so readouts
 *  like the live pocket % glide instead of jumping. Returns `target` directly
 *  when it's null or under reduced motion. */
export function useTweenedNumber(
  target: number | null,
  ms = 280,
): number | null {
  const [shown, setShown] = useState(target);
  const from = useRef(target);
  const shownRef = useRef(target);

  useEffect(() => {
    if (target === null || shownRef.current === null || reduced()) {
      shownRef.current = target;
      setShown(target);
      return;
    }
    from.current = shownRef.current;
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / ms);
      const eased = 1 - (1 - p) ** 3;
      const v =
        (from.current as number) + (target - (from.current as number)) * eased;
      shownRef.current = v;
      setShown(v);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);

  return shown;
}
