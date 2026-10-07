import { type RefObject, useEffect } from 'react';
import { ScrollTrigger } from './gsap';
import { prefersReducedMotion } from './reducedMotion';

/**
 * Writes scroll progress through `ref` into its `--p` custom property (0..1), so CSS can
 * draw lines and move markers in step with the scroll. Reduced motion pins it to 1.
 */
export function useScrub(
  ref: RefObject<HTMLElement | null>,
  start = 'top 75%',
  end = 'bottom 55%',
): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (prefersReducedMotion()) {
      el.style.setProperty('--p', '1');
      return;
    }
    const st = ScrollTrigger.create({
      trigger: el,
      start,
      end,
      scrub: true,
      onUpdate: (self) => el.style.setProperty('--p', self.progress.toFixed(4)),
    });
    el.style.setProperty('--p', st.progress.toFixed(4));
    return () => st.kill();
  }, [ref, start, end]);
}
