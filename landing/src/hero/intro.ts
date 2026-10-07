import { FOOTPRINT_LENGTH, markShapes } from '../components/logoGeometry';
import { gsap } from '../lib/gsap';
import { intro } from './state';

export interface IntroRefs {
  overlay: HTMLElement;
  logo: HTMLElement;
  footprint: SVGPolygonElement;
  top: SVGPolygonElement;
  left: SVGPolygonElement;
  right: SVGPolygonElement;
  dot: SVGCircleElement;
  letters: HTMLElement[];
  heroLines: HTMLElement[];
  heroRest: HTMLElement[];
}

function setLift(r: IntroRefs, lift: number): void {
  const s = markShapes(lift);
  r.top.setAttribute('points', s.top);
  r.left.setAttribute('points', s.left);
  r.right.setAttribute('points', s.right);
  r.dot.setAttribute('cy', String(s.dot[1]));
}

/** Initial (pre-intro) state; call before the first paint. */
export function primeIntro(r: IntroRefs): void {
  setLift(r, 0);
  gsap.set(r.footprint, { strokeDasharray: FOOTPRINT_LENGTH, strokeDashoffset: FOOTPRINT_LENGTH });
  gsap.set([r.top, r.left, r.right, r.dot], { opacity: 0 });
  gsap.set(r.letters, { yPercent: 115 });
  gsap.set(r.heroLines, { yPercent: 110 });
  gsap.set(r.heroRest, { autoAlpha: 0, y: 24 });
  Object.assign(intro, { plan: 0, rise: 0, camera: 0, props: 0, life: 0, chips: 0 });
}

/**
 * The one orchestrated moment of the page: the logo is drawn as a plan and lifted into a
 * block while the site plan is drawn on the ground and the buildings rise out of it.
 * Then the logo docks into the nav and the headline comes in.
 */
export function buildIntro(r: IntroRefs, onDone: () => void): gsap.core.Timeline {
  const lift = { v: 0 };
  // Measured once, when the docking tween starts (GSAP evaluates x before y and scale).
  let dock = { x: 0, y: 0, scale: 1 };
  const tl = gsap.timeline({ paused: true, onComplete: onDone });

  tl.to(r.footprint, { strokeDashoffset: 0, duration: 0.8, ease: 'power2.inOut' }, 0)
    .to(intro, { plan: 1, duration: 1.7, ease: 'power1.inOut' }, 0.15)
    .to([r.top, r.left, r.right], { opacity: 1, duration: 0.2, ease: 'none' }, 0.7)
    .to(
      lift,
      { v: 1, duration: 0.75, ease: 'back.out(1.5)', onUpdate: () => setLift(r, lift.v) },
      0.7,
    )
    .to(r.dot, { opacity: 1, duration: 0.2 }, 1.3)
    .to(r.footprint, { opacity: 0, duration: 0.4 }, 1.2)
    .to(r.letters, { yPercent: 0, duration: 0.6, ease: 'power3.out', stagger: 0.045 }, 0.85)
    .to(intro, { rise: 1, duration: 2.1, ease: 'power1.inOut' }, 1.3)
    .to(intro, { camera: 1, duration: 2.6, ease: 'none' }, 1.2)
    .to(intro, { props: 1, duration: 1.5, ease: 'none' }, 2.6)
    .to(
      r.logo,
      {
        duration: 0.85,
        ease: 'power3.inOut',
        x: () => (dock = flip(r.logo)).x,
        y: () => dock.y,
        scale: () => dock.scale,
      },
      3.5,
    )
    .to(intro, { life: 1, duration: 0.8, ease: 'power1.out' }, 3.6)
    .to(r.heroLines, { yPercent: 0, duration: 0.9, ease: 'power4.out', stagger: 0.08 }, 3.75)
    .to(r.heroRest, { autoAlpha: 1, y: 0, duration: 0.7, ease: 'power3.out', stagger: 0.08 }, 4.05)
    .to(intro, { chips: 1, duration: 0.6, ease: 'power1.out' }, 4.3)
    .set(r.overlay, { autoAlpha: 0 }, 4.4);

  return tl;
}

/** Offset and scale that put the overlay logo exactly over the nav logo. */
function flip(logo: HTMLElement): { x: number; y: number; scale: number } {
  const target = document.querySelector<HTMLElement>('[data-logo-target]');
  if (!target) return { x: 0, y: -window.innerHeight / 2, scale: 0.3 };
  const prev = logo.style.transform;
  logo.style.transform = 'none';
  const from = logo.getBoundingClientRect();
  logo.style.transform = prev;
  const to = target.getBoundingClientRect();
  return { x: to.left - from.left, y: to.top - from.top, scale: to.width / from.width };
}
