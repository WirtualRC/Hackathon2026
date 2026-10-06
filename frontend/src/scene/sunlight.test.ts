import { describe, expect, it } from 'vitest';
import { hourOf, lighting } from './sunlight';

describe('lighting', () => {
  it('is full day at noon and night at midnight', () => {
    expect(lighting(13).daylight).toBeCloseTo(1);
    expect(lighting(0).daylight).toBe(0);
    expect(lighting(23).daylight).toBe(0);
  });

  it('has twilight around sunrise and sunset', () => {
    const dawn = lighting(6.5).daylight;
    expect(dawn).toBeGreaterThan(0.2);
    expect(dawn).toBeLessThan(0.8);
    expect(lighting(19.5).daylight).toBeCloseTo(dawn, 5);
  });

  it('puts the sun high at midday and below the horizon at night', () => {
    expect(lighting(13).sunElevation).toBeGreaterThan(0.9);
    expect(lighting(2).sunElevation).toBeLessThan(0);
  });

  it('reads the local hour of a timestamp', () => {
    const d = new Date(2026, 9, 6, 7, 45, 30);
    expect(hourOf(d.getTime())).toBeCloseTo(7.7583, 3);
  });
});
