import type { VehicleState } from '../api/wsTypes';
import type { VehicleSample } from '../store/liveState';

export type Pose = Pick<
  VehicleState,
  'x' | 'y' | 'floor' | 'heading' | 'speed' | 'energy_level' | 'status'
>;

export const createPose = (): Pose => ({
  x: 0,
  y: 0,
  floor: 0,
  heading: 0,
  speed: 0,
  energy_level: 0,
  status: 'idle',
});

/** Rendering lags one real second behind the newest data (in sim ms: 1000 × rate). */
export const RENDER_DELAY_REAL_MS = 1000;
/** Beyond the newest sample, extrapolate at most this long (real ms), then hold. */
export const MAX_EXTRAPOLATION_REAL_MS = 500;
/** Larger jumps between samples are treated as teleports, not motion. */
const TELEPORT_DISTANCE = 150;

/** Signed smallest difference b - a, in (-π, π]. */
export function angleDelta(a: number, b: number): number {
  let d = (b - a) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d <= -Math.PI) d += 2 * Math.PI;
  return d;
}

function copy(out: Pose, s: VehicleState): void {
  out.x = s.x;
  out.y = s.y;
  out.floor = s.floor;
  out.heading = s.heading;
  out.speed = s.speed;
  out.energy_level = s.energy_level;
  out.status = s.status;
}

/**
 * Pose at `renderTs` from a time-ordered buffer, written into `out` (no allocations).
 * Linear position, shortest-arc heading. Returns false when the buffer is empty.
 */
export function samplePose(
  buffer: readonly VehicleSample[] | undefined,
  renderTs: number,
  out: Pose,
  maxExtrapolationMs = MAX_EXTRAPOLATION_REAL_MS,
): boolean {
  if (!buffer || buffer.length === 0) return false;
  const first = buffer[0];
  if (renderTs <= first.ts || buffer.length === 1) {
    copy(out, first.state);
    return true;
  }

  for (let i = 1; i < buffer.length; i++) {
    const a = buffer[i - 1];
    const b = buffer[i];
    if (renderTs > b.ts) continue;
    const t = (renderTs - a.ts) / (b.ts - a.ts);
    const sa = a.state;
    const sb = b.state;
    copy(out, t < 0.5 ? sa : sb);
    if (Math.hypot(sb.x - sa.x, sb.y - sa.y) > TELEPORT_DISTANCE || sa.floor !== sb.floor) {
      return true;
    }
    out.x = sa.x + (sb.x - sa.x) * t;
    out.y = sa.y + (sb.y - sa.y) * t;
    out.heading = sa.heading + angleDelta(sa.heading, sb.heading) * t;
    out.speed = sa.speed + (sb.speed - sa.speed) * t;
    return true;
  }

  // Past the newest sample: short extrapolation along the last segment, then hold.
  const last = buffer[buffer.length - 1];
  const prev = buffer[buffer.length - 2];
  copy(out, last.state);
  const dt = last.ts - prev.ts;
  if (dt <= 0 || prev.state.floor !== last.state.floor) return true;
  const ahead = Math.min(renderTs - last.ts, maxExtrapolationMs);
  const k = ahead / dt;
  const dx = last.state.x - prev.state.x;
  const dy = last.state.y - prev.state.y;
  if (Math.hypot(dx, dy) > TELEPORT_DISTANCE || last.state.status !== 'moving') return true;
  out.x += dx * k;
  out.y += dy * k;
  return true;
}
