import { backOut, clamp01 } from './random';

/** Radius that the rise wave covers, metres from the site centre. */
export const WAVE_RADIUS = 250;
/** Share of `intro.rise` spent sweeping the wave across the site. */
export const WAVE_SPREAD = 0.55;
/** Share of `intro.rise` one object takes to grow. */
export const GROW = 0.45;

/** When (in `intro.rise` units) an object at (x, z) starts to rise. */
export function waveStart(x: number, z: number): number {
  return (Math.min(Math.hypot(x, z), WAVE_RADIUS) / WAVE_RADIUS) * WAVE_SPREAD;
}

/** Vertical scale of an object at (x, z) for a given `rise` progress, with a slight overshoot. */
export function riseScale(rise: number, x: number, z: number): number {
  const t = clamp01((rise - waveStart(x, z)) / GROW);
  return t >= 1 ? 1 : backOut(t, 1.2);
}

/** Radius of the ground ring at the wave front. */
export function waveFront(rise: number): number {
  return (rise / WAVE_SPREAD) * WAVE_RADIUS;
}
