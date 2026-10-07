/**
 * Mutable scene state shared by GSAP timelines, ScrollTrigger and `useFrame`.
 * Plain objects on purpose: they change every frame and never go through React state.
 */
export const intro = {
  /** General plan lines drawn on the ground. */
  plan: 0,
  /** Buildings rising out of the ground (wave from the centre). */
  rise: 0,
  /** Camera tilt from the top-down plan view to the hero angle. */
  camera: 0,
  /** Containers, cranes, trees and sensor pins. */
  props: 0,
  /** Vehicles start moving. */
  life: 0,
  /** Telemetry chips over the model. */
  chips: 0,
};

export const story = {
  /** Scroll progress through the story chapters, 0..1. */
  p: 0,
};

export const pointer = { x: 0, y: 0 };

export const sceneFlags = {
  reduced: false,
  /** Set once the intro is over; enables hover and idle orbit. */
  introDone: false,
  hovered: null as string | null,
};

/** Per-frame story effects, written by the story director and read by scene parts. */
export const fx = {
  /** 0 = daylight model, 1 = dark dispatcher palette. */
  dispatch: 0,
  /** Route lines along the vehicle loops. */
  routes: 0,
  /** Office floors pulled apart, with people inside. */
  officeSplit: 0,
  /** Incident on warehouse 2: pin turns red, alarm rings spread. */
  alert: 0,
  /** History: seconds the vehicles are wound back. */
  rewind: 0,
  /** Vehicle tracks behind the trucks. */
  tracks: 0,
  /** Fill-level bars over the warehouses. */
  bars: 0,
  /** Plate recognised at the checkpoint (card over the booth). */
  lpr: 0,
  /** Checkpoint barrier lift, 0..1 (driven by trucks nearby). */
  barrier: 0,
};

/** Simulation clock of the model, seconds. */
export const clock = { t: 0 };
