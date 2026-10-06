/**
 * Per-frame scene environment shared by components through `useFrame` (no React state):
 * written by DayNight, read by buildings (windows, alarm halo) and street lamps.
 */
export const environment = {
  /** 0 = day, 1 = night. */
  night: 0,
  /** Building id -> people / capacity (0..1), refreshed once a second. */
  occupancy: new Map<number, number>(),
  /** Buildings with at least one sensor in alarm, refreshed once a second. */
  alarmBuildings: new Set<number>(),
};
