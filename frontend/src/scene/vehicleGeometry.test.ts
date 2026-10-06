import { describe, expect, it } from 'vitest';
import type { VehicleType } from '../api/wsTypes';
import { vehicleGeometry } from './vehicleGeometry';

const SIZE: Record<VehicleType, [number, number]> = {
  truck: [10, 4],
  forklift: [3, 2.5], // body 2.5 m + forks
  electrocar: [3, 2.2],
  car: [4.5, 1.8],
};

describe('vehicleGeometry', () => {
  it.each(Object.keys(SIZE) as VehicleType[])(
    '%s is one coloured mesh of the right size',
    (type) => {
      const g = vehicleGeometry(type);
      expect(g.getAttribute('color').count).toBe(g.getAttribute('position').count);
      g.computeBoundingBox();
      const b = g.boundingBox!;
      const [length, height] = SIZE[type];
      expect(b.max.x - b.min.x).toBeCloseTo(length, 0);
      expect(b.max.y).toBeLessThan(height + 0.3);
      expect(b.min.y).toBeGreaterThanOrEqual(-0.01);
    },
  );

  it('puts the truck cab at the front (+X)', () => {
    const g = vehicleGeometry('truck');
    // The cab (orange) is the tallest part near +X: the highest vertex in front is the cab roof.
    const pos = g.getAttribute('position');
    let frontTop = -Infinity;
    for (let i = 0; i < pos.count; i++)
      if (pos.getX(i) > 3) frontTop = Math.max(frontTop, pos.getY(i));
    expect(frontTop).toBeCloseTo(3.65, 1);
  });
});
