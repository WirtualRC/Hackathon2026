import * as THREE from 'three';

/**
 * Shared materials. Each has a daylight colour (architectural model) and a dispatch colour
 * (the dark product palette); `applyDispatch(k)` blends between them.
 */
interface Dual {
  material: THREE.MeshStandardMaterial;
  day: THREE.Color;
  night: THREE.Color;
}

const duals: Dual[] = [];

function dual(
  day: string,
  night: string,
  params: THREE.MeshStandardMaterialParameters = {},
): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, ...params });
  material.color.set(day);
  duals.push({ material, day: new THREE.Color(day), night: new THREE.Color(night) });
  return material;
}

export const mat = {
  wall: dual('#f6f7f8', '#1b2432'),
  roof: dual('#e3e7eb', '#151c27'),
  rib: dual('#d5dbe1', '#253042'),
  dark: dual('#3b4660', '#0d1219'),
  glass: dual('#9fbde6', '#1d3f63', { roughness: 0.18, metalness: 0.1, transparent: true }),
  solar: dual('#2a3a66', '#0f1a33', { roughness: 0.35, metalness: 0.2 }),
  cobalt: dual('#2647f0', '#2647f0'),
  marking: dual('#ffc21a', '#ffc21a'),
  alert: dual('#ff4a2b', '#ff4a2b'),
  podium: dual('#e2e6eb', '#0f151e'),
  road: dual('#cdd4dc', '#1a222d'),
  yard: dual('#d8dee4', '#141b25'),
  rail: dual('#7d8799', '#3a4558'),
  tree: dual('#a9c5a8', '#16241f'),
  /** Multiplied by per-instance colours (containers, cabs). */
  tinted: dual('#ffffff', '#6d7788'),
  trailer: dual('#fbfbfb', '#3a4456'),
  /** Vehicles: vertex colours (dark glass, wheels) × instance colour (paint). */
  vehicle: dual('#ffffff', '#5d687c', { vertexColors: true, roughness: 0.7 }),
};

/** Container and vehicle paint, taken from the page palette. */
export const paint = {
  marking: new THREE.Color('#ffc21a'),
  cobalt: new THREE.Color('#2647f0'),
  alert: new THREE.Color('#ff4a2b'),
  white: new THREE.Color('#f4f6f8'),
  ink: new THREE.Color('#3b4660'),
  teal: new THREE.Color('#2aa39a'),
};

export const groundColor = { day: new THREE.Color('#edf0f3'), night: new THREE.Color('#0b0e14') };

/** Edge lines that appear in dispatch mode (the product's cyan). */
export const edgeMaterial = new THREE.LineBasicMaterial({
  color: '#22b8cf',
  transparent: true,
  opacity: 0,
  depthWrite: false,
});

/** Glowing dispatch accents: pins, beacons, routes. Values above 1 feed the bloom pass. */
export const glow = {
  signal: new THREE.MeshBasicMaterial({ color: new THREE.Color('#22b8cf').multiplyScalar(2.2) }),
  alert: new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff4a2b').multiplyScalar(2.4) }),
  people: new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd166').multiplyScalar(1.8) }),
};

let lastK = -1;

export function applyDispatch(k: number): void {
  if (Math.abs(k - lastK) < 1e-4) return;
  lastK = k;
  for (const d of duals) d.material.color.lerpColors(d.day, d.night, k);
  // Glass clears up in dispatch mode so people inside the office show through.
  mat.glass.opacity = 1 - 0.72 * k;
  mat.glass.depthWrite = k < 0.5;
  mat.glass.emissive.set('#22b8cf').multiplyScalar(0.06 * k);
  edgeMaterial.opacity = 0.55 * k;
}
