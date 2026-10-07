/** True when the viewer asked for less motion (or `?motion=0` for checks). */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  if (new URLSearchParams(location.search).get('motion') === '0') return true;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
