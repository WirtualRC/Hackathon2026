import { type BufferGeometry, ExtrudeGeometry, Shape, ShapeGeometry } from 'three';
import type { Point } from '../api/sceneTypes';

/** Shape in the XY plane from domain points; rotate with `toGround` before use. */
export function polygonToShape(points: readonly Point[]): Shape {
  const shape = new Shape();
  points.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
  shape.closePath();
  return shape;
}

/**
 * Lays an XY-plane geometry onto the ground: (x, y, z) -> (x, z, -y).
 * So domain (x, y) lands on three.js (x, 0, -y) — consistent with coords.ts —
 * and extrusion depth (+Z) becomes height (+Y).
 */
export function toGround<G extends BufferGeometry>(geometry: G): G {
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}

/** Vertical prism of `height` metres over a domain polygon, base at y = 0. */
export function extrudePolygon(points: readonly Point[], height: number): ExtrudeGeometry {
  return toGround(
    new ExtrudeGeometry(polygonToShape(points), { depth: height, bevelEnabled: false }),
  );
}

/** Flat polygon at y = 0 (shift the mesh to raise it). */
export function flatPolygon(points: readonly Point[]): ShapeGeometry {
  return toGround(new ShapeGeometry(polygonToShape(points)));
}
