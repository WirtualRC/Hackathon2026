/**
 * Estimates the simulation clock between server ticks.
 * `rate` (sim ms per real ms) is an EMA of observed Δsim/Δreal, so SIM_SPEED changes
 * are picked up automatically. `now()` never goes backwards between resets.
 */
export class SimClockEstimator {
  rate = 1;
  private lastSim = 0;
  private lastReal = 0;
  private lastReturned = 0;
  private hasSample = false;
  private readonly realNow: () => number;
  private readonly alpha: number;

  constructor(realNow: () => number = () => performance.now(), alpha = 0.3) {
    this.realNow = realNow;
    this.alpha = alpha;
  }

  get ready(): boolean {
    return this.hasSample;
  }

  /** Feed the timestamp of a received tick/snapshot. */
  observe(simTs: number): void {
    const real = this.realNow();
    if (this.hasSample) {
      const dReal = real - this.lastReal;
      const dSim = simTs - this.lastSim;
      if (dSim < 0) {
        // Simulation restarted or jumped back: start over.
        this.reset(simTs);
        return;
      }
      if (dReal > 50 && dSim > 0) this.rate += this.alpha * (dSim / dReal - this.rate);
    }
    this.lastSim = simTs;
    this.lastReal = real;
    this.hasSample = true;
  }

  /** Hard reset (new snapshot); keeps the learned rate. */
  reset(simTs: number): void {
    this.lastSim = simTs;
    this.lastReal = this.realNow();
    this.lastReturned = simTs;
    this.hasSample = true;
  }

  now(): number {
    if (!this.hasSample) return 0;
    const est = this.lastSim + (this.realNow() - this.lastReal) * this.rate;
    if (est > this.lastReturned) this.lastReturned = est;
    return this.lastReturned;
  }
}
