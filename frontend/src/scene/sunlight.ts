import { Color } from 'three';

export interface Lighting {
  /** 0 = night, 1 = full day. */
  daylight: number;
  /** Sun height above the horizon, radians (negative at night). */
  sunElevation: number;
  /** Sun direction around the vertical axis, radians (0 = east, counter-clockwise). */
  sunAzimuth: number;
}

const SUNRISE = 6.5;
const SUNSET = 19.5;
const TWILIGHT_H = 1;

const smooth = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

/** Local hour (0–24, fractional) of a sim timestamp. */
export function hourOf(ts: number): number {
  const d = new Date(ts);
  return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
}

/** Simple sun model: rises in the east, highest at noon in the south, sets in the west. */
export function lighting(hour: number): Lighting {
  const dayLen = SUNSET - SUNRISE;
  const t = (hour - SUNRISE) / dayLen; // 0 at sunrise, 1 at sunset
  const sunElevation = Math.sin(Math.PI * t) * (Math.PI / 3);
  const daylight =
    smooth((hour - SUNRISE + TWILIGHT_H) / (2 * TWILIGHT_H)) *
    smooth((SUNSET + TWILIGHT_H - hour) / (2 * TWILIGHT_H));
  // East (0) at sunrise through south (-π/2) to west (-π).
  const sunAzimuth = -Math.PI * Math.min(1, Math.max(0, t));
  return { daylight, sunElevation, sunAzimuth };
}

const DAY_SKY = new Color('#1a2433');
const NIGHT_SKY = new Color('#04060a');
const DAY_SUN = new Color('#fff1dc');
const DUSK_SUN = new Color('#ffb070');
const MOON = new Color('#8fa8ff');

export function skyColor(daylight: number, out: Color): Color {
  return out.copy(NIGHT_SKY).lerp(DAY_SKY, daylight);
}

/** Warm near the horizon, white at noon; bluish moonlight at night. */
export function sunColor(l: Lighting, out: Color): Color {
  if (l.daylight <= 0.02) return out.copy(MOON);
  const k = Math.min(1, Math.max(0, l.sunElevation / 0.5));
  return out.copy(DUSK_SUN).lerp(DAY_SUN, k);
}
