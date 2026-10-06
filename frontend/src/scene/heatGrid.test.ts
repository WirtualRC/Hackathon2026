import { describe, expect, it } from 'vitest';
import type { TrackPoint } from '../store/liveState';
import { accumulateHeat, heatColor } from './heatGrid';

describe('heatmap', () => {
  it('counts street-level visits per 5 m cell', () => {
    const track: TrackPoint[] = [
      [0, 1, 1, 0],
      [1, 2, 2, 0],
      [2, 7, 1, 0],
      [3, 2, 12, 0],
      [4, 2, 2, 1], // indoor: ignored
      [5, 999, 2, 0], // outside: ignored
    ];
    const g = accumulateHeat([track], 20, 20);
    expect(g.cols).toBe(4);
    expect(g.rows).toBe(4);
    expect(g.counts[0]).toBe(2);
    expect(g.counts[1]).toBe(1);
    expect(g.counts[2 * 4 + 0]).toBe(1);
    expect(g.max).toBe(2);
  });

  it('maps intensity to colour', () => {
    expect(heatColor(0)[3]).toBe(0);
    expect(heatColor(1).slice(0, 3)).toEqual([255, 50, 30]);
    expect(heatColor(0.5).slice(0, 3)).toEqual([255, 220, 40]);
  });
});
