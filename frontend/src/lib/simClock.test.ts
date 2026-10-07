import { describe, expect, it } from 'vitest';
import { RingBuffer } from './ringBuffer';
import { SimClockEstimator } from './simClock';

function fakeClock() {
  let t = 0;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

describe('SimClockEstimator', () => {
  it('returns 0 before the first sample', () => {
    expect(new SimClockEstimator(() => 0).now()).toBe(0);
  });

  it('extrapolates from the last tick at rate 1', () => {
    const c = fakeClock();
    const clock = new SimClockEstimator(c.now);
    clock.observe(1_000_000);
    c.advance(400);
    expect(clock.now()).toBe(1_000_400);
  });

  it('learns the simulation speed', () => {
    const c = fakeClock();
    const clock = new SimClockEstimator(c.now);
    let sim = 0;
    for (let i = 0; i < 30; i++) {
      clock.observe(sim);
      c.advance(1000);
      sim += 10_000;
    }
    expect(clock.rate).toBeCloseTo(10, 1);
  });

  it('never goes backwards between ticks', () => {
    const c = fakeClock();
    const clock = new SimClockEstimator(c.now);
    clock.observe(0);
    c.advance(1200);
    const before = clock.now(); // 1200 — ahead of the next tick
    clock.observe(1000);
    expect(clock.now()).toBeGreaterThanOrEqual(before);
  });

  it('resets when the simulation jumps back', () => {
    const c = fakeClock();
    const clock = new SimClockEstimator(c.now);
    clock.observe(50_000);
    c.advance(1000);
    clock.observe(10_000);
    expect(clock.now()).toBe(10_000);
  });
});

describe('RingBuffer', () => {
  it('drops the oldest items', () => {
    const rb = new RingBuffer<number>(3);
    [1, 2, 3, 4, 5].forEach((n) => rb.push(n));
    expect(rb.toArray()).toEqual([3, 4, 5]);
    expect(rb.size).toBe(3);
    expect(rb.at(0)).toBe(3);
    expect(rb.last()).toBe(5);
  });
});
