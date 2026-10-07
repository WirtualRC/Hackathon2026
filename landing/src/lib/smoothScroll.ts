import Lenis from 'lenis';
import { gsap, ScrollTrigger } from './gsap';
import { prefersReducedMotion } from './reducedMotion';

let lenis: Lenis | null = null;

/** Lenis driven by the GSAP ticker so ScrollTrigger and smooth scroll share one clock. */
export function startSmoothScroll(): () => void {
  if (prefersReducedMotion()) return () => {};
  const instance = new Lenis({ lerp: 0.1, wheelMultiplier: 0.9 });
  lenis = instance;
  instance.on('scroll', ScrollTrigger.update);
  const tick = (time: number): void => instance.raf(time * 1000);
  gsap.ticker.add(tick);
  gsap.ticker.lagSmoothing(0);
  return () => {
    gsap.ticker.remove(tick);
    instance.destroy();
    lenis = null;
  };
}

export function scrollToTarget(target: string | HTMLElement, offset = 0): void {
  const el = typeof target === 'string' ? document.querySelector<HTMLElement>(target) : target;
  if (!el) return;
  if (lenis) {
    lenis.scrollTo(el, { offset, duration: 1.4 });
  } else {
    const top = el.getBoundingClientRect().top + window.scrollY + offset;
    window.scrollTo({ top, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  }
}

/** Blocks wheel/touch scrolling (used while the hero intro plays). */
export function setScrollLocked(locked: boolean): void {
  if (lenis) {
    if (locked) lenis.stop();
    else lenis.start();
  }
  document.documentElement.style.overflow = locked ? 'hidden' : '';
}
