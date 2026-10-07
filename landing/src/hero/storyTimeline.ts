import { clamp01, lerp, smoothstep } from './random';

/**
 * Scroll choreography of the hero + story block. `p` is scroll progress through the whole
 * pinned block (0 = hero, 1 = leaving the story). Pure functions, unit-tested.
 */

export const CHAPTERS = 5;

/** [start, end] of each chapter's hold in `p`. */
export const chapterWindows: [number, number][] = [
  [0.1, 0.22],
  [0.3, 0.42],
  [0.5, 0.62],
  [0.7, 0.8],
  [0.88, 0.95],
];

/** Fade-in/out of a window, with `edge` long ramps outside it. */
export function windowWeight(p: number, [a, b]: [number, number], edge = 0.035): number {
  return smoothstep(a - edge, a, p) * (1 - smoothstep(b, b + edge, p));
}

/** Local progress through chapter `i`, 0..1 across its window. */
export function chapterLocal(p: number, i: number): number {
  const [a, b] = chapterWindows[i];
  return clamp01((p - a) / (b - a));
}

/** Most visible chapter, or −1 on the hero / exit. */
export function activeChapter(p: number): number {
  let best = -1;
  let bestW = 0.5;
  chapterWindows.forEach((w, i) => {
    const weight = windowWeight(p, w);
    if (weight > bestW) {
      best = i;
      bestW = weight;
    }
  });
  return best;
}

export interface StoryFx {
  dispatch: number;
  routes: number;
  officeSplit: number;
  alert: number;
  rewind: number;
  tracks: number;
  bars: number;
  lpr: number;
}

/** Seconds the history chapter winds the vehicles back at its deepest point. */
export const MAX_REWIND = 420;

export function storyFx(p: number): StoryFx {
  const [, b4] = chapterWindows[3];
  const [a4] = chapterWindows[3];
  return {
    dispatch: smoothstep(0.02, 0.09, p) * (1 - smoothstep(0.955, 0.995, p)),
    routes: windowWeight(p, chapterWindows[0]),
    lpr: smoothstep(0.15, 0.17, p) * (1 - smoothstep(0.25, 0.27, p)),
    officeSplit: windowWeight(p, chapterWindows[1], 0.05),
    alert: windowWeight(p, chapterWindows[2]),
    tracks: windowWeight(p, chapterWindows[3]),
    rewind: smoothstep(a4 - 0.01, b4, p) * (1 - smoothstep(b4, b4 + 0.04, p)) * MAX_REWIND,
    bars: windowWeight(p, chapterWindows[4]),
  };
}

export interface Pose {
  /** Look-at target. */
  tx: number;
  ty: number;
  tz: number;
  /** Distance from target. */
  r: number;
  /** Angle from straight down, radians (0 = top view). */
  polar: number;
  /** Rotation around the vertical axis; 0 = camera south of the target. */
  az: number;
  /** Sideways shift of the framing in metres (positive moves the model right on screen). */
  shift: number;
}

export const poses = {
  plan: { tx: 0, ty: 0, tz: -5, r: 600, polar: 0.0001, az: 0.05, shift: 0 },
  hero: { tx: 0, ty: 0, tz: 40, r: 500, polar: 1.0, az: 0.52, shift: 115 },
  transport: { tx: 30, ty: 0, tz: 78, r: 210, polar: 1.0, az: 0.72, shift: 60 },
  office: { tx: 168, ty: 22, tz: 30, r: 135, polar: 1.12, az: 0.62, shift: 32 },
  incident: { tx: -108, ty: 8, tz: 26, r: 165, polar: 0.92, az: -0.2, shift: 40 },
  history: { tx: 50, ty: 0, tz: -30, r: 380, polar: 0.62, az: 0.22, shift: 70 },
  analytics: { tx: -80, ty: 4, tz: -20, r: 380, polar: 0.9, az: -0.2, shift: 80 },
  exit: { tx: 10, ty: 0, tz: 0, r: 560, polar: 0.92, az: 0.2, shift: 0 },
} satisfies Record<string, Pose>;

/** Camera keyframes over `p`; consecutive equal poses make a hold. */
export const keyframes: { at: number; pose: Pose }[] = [
  { at: 0, pose: poses.hero },
  { at: chapterWindows[0][0], pose: poses.transport },
  { at: chapterWindows[0][1], pose: { ...poses.transport, az: 1.0, r: 185 } },
  { at: chapterWindows[1][0], pose: poses.office },
  { at: chapterWindows[1][1], pose: { ...poses.office, az: 0.8 } },
  { at: chapterWindows[2][0], pose: poses.incident },
  { at: chapterWindows[2][1], pose: { ...poses.incident, az: -0.4, r: 150 } },
  { at: chapterWindows[3][0], pose: poses.history },
  { at: chapterWindows[3][1], pose: { ...poses.history, az: 0.1 } },
  { at: chapterWindows[4][0], pose: poses.analytics },
  { at: chapterWindows[4][1], pose: { ...poses.analytics, az: -0.35 } },
  { at: 1, pose: poses.exit },
];

export function lerpPose(a: Pose, b: Pose, t: number): Pose {
  return {
    tx: lerp(a.tx, b.tx, t),
    ty: lerp(a.ty, b.ty, t),
    tz: lerp(a.tz, b.tz, t),
    r: lerp(a.r, b.r, t),
    polar: lerp(a.polar, b.polar, t),
    az: lerp(a.az, b.az, t),
    shift: lerp(a.shift, b.shift, t),
  };
}

const easeInOut = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

export function poseAt(p: number): Pose {
  if (p <= keyframes[0].at) return keyframes[0].pose;
  for (let i = 1; i < keyframes.length; i++) {
    const a = keyframes[i - 1];
    const b = keyframes[i];
    if (p <= b.at) {
      const t = (p - a.at) / (b.at - a.at);
      // Holds (inside a chapter) drift linearly; moves between chapters ease in and out.
      const inside = chapterWindows.some(([s, e]) => a.at === s && b.at === e);
      return lerpPose(a.pose, b.pose, inside ? t : easeInOut(t));
    }
  }
  return keyframes[keyframes.length - 1].pose;
}

/** Intro camera: top-down plan view tilting into the hero angle. */
export function introPose(t: number): Pose {
  return lerpPose(poses.plan, poses.hero, easeInOut(clamp01(t)));
}
