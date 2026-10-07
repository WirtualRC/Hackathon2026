import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Unit primitives with their base at y = 0, scaled per mesh. */
export const unitBox = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
export const unitBoxEdges = new THREE.EdgesGeometry(unitBox);
export const unitCylinder = new THREE.CylinderGeometry(0.5, 0.5, 1, 28).translate(0, 0.5, 0);
export const unitCylinderEdges = new THREE.EdgesGeometry(unitCylinder, 30);
export const unitCone = new THREE.ConeGeometry(0.5, 1, 28).translate(0, 0.5, 0);
export const unitSphere = new THREE.SphereGeometry(0.5, 16, 12);

/**
 * Saw-tooth roof: `n` right-triangle prisms along z, steep glazed side facing north (−z).
 * Returns geometry centred on x/z with its base at y = 0.
 */
export function sawRoof(w: number, d: number, n: number, toothH: number): THREE.BufferGeometry {
  const td = d / n;
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < n; i++) {
    const shape = new THREE.Shape([
      new THREE.Vector2(0, 0),
      new THREE.Vector2(td, 0),
      new THREE.Vector2(td, toothH),
    ]);
    const g = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false });
    // Extrusion runs along +z; turned to run along +x, the profile lands in z ∈ [−td, 0]
    // with the vertical side at −td (north).
    g.rotateY(Math.PI / 2);
    g.translate(-w / 2, 0, -d / 2 + (i + 1) * td);
    parts.push(g);
  }
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return merged ?? new THREE.BufferGeometry();
}
