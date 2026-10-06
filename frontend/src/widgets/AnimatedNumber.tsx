import { useLayoutEffect, useRef } from 'react';

interface AnimatedNumberProps {
  value: number;
  /** Decimal places. */
  digits?: number;
  durationMs?: number;
}

const fmt = (v: number, digits: number) =>
  v.toLocaleString('ru-RU', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/**
 * Count-up from the previous value. The text is written straight to the DOM (React never
 * owns the text node), so animation frames cause no re-renders.
 */
export function AnimatedNumber({ value, digits = 0, durationMs = 600 }: AnimatedNumberProps) {
  const el = useRef<HTMLSpanElement>(null);
  const shown = useRef<number | null>(null);

  useLayoutEffect(() => {
    const node = el.current;
    if (!node) return;
    const from = shown.current;
    if (from === null || from === value || !Number.isFinite(from)) {
      shown.current = value;
      node.textContent = fmt(value, digits);
      return;
    }
    // One clock for start and frames: rAF timestamps may use a different time origin.
    const start = performance.now();
    let raf = 0;
    const step = () => {
      const k = Math.min(1, Math.max(0, (performance.now() - start) / durationMs));
      const eased = 1 - (1 - k) ** 3;
      shown.current = from + (value - from) * eased;
      node.textContent = fmt(shown.current, digits);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      // Interrupted: continue from the target next time.
      shown.current = value;
      node.textContent = fmt(value, digits);
    };
  }, [value, digits, durationMs]);

  return <span ref={el} />;
}
