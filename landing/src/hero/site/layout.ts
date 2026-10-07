/**
 * The fictional distribution centre shown in the hero. Units are metres in three.js
 * world space: x to the east, z to the south, y up. Nothing here is shared with the
 * dispatcher app; the site is designed for the promo page only.
 */

export type BuildingKind =
  | 'crossdock'
  | 'highbay'
  | 'warehouse'
  | 'workshop'
  | 'office'
  | 'boiler'
  | 'garage'
  | 'checkpoint'
  | 'silos'
  | 'tower';

export interface BuildingDef {
  id: string;
  name: string;
  kind: BuildingKind;
  /** Footprint centre. */
  x: number;
  z: number;
  /** Size along x and z. */
  w: number;
  d: number;
  h: number;
  roof?: 'flat' | 'solar' | 'saw';
  floors?: number;
}

export const buildings: BuildingDef[] = [
  { id: 'crossdock', name: 'Кросс-док', kind: 'crossdock', x: -70, z: -72, w: 170, d: 46, h: 13 },
  { id: 'highbay', name: 'Высотный склад', kind: 'highbay', x: -182, z: -62, w: 30, d: 62, h: 40 },
  { id: 'wh2', name: 'Склад №2', kind: 'warehouse', x: -108, z: 28, w: 72, d: 40, h: 12 },
  {
    id: 'wh3',
    name: 'Склад №3',
    kind: 'warehouse',
    x: -24,
    z: 28,
    w: 72,
    d: 40,
    h: 12,
    roof: 'solar',
  },
  {
    id: 'workshop',
    name: 'Цех сборки',
    kind: 'workshop',
    x: 80,
    z: 30,
    w: 74,
    d: 46,
    h: 12,
    roof: 'saw',
  },
  { id: 'office', name: 'Офис', kind: 'office', x: 170, z: 30, w: 32, d: 24, h: 21, floors: 5 },
  { id: 'boiler', name: 'Котельная', kind: 'boiler', x: -182, z: 30, w: 24, d: 26, h: 10 },
  { id: 'garage', name: 'Сервис', kind: 'garage', x: 165, z: 110, w: 40, d: 22, h: 8 },
  { id: 'checkpoint', name: 'КПП', kind: 'checkpoint', x: 37, z: 122, w: 8, d: 10, h: 4.5 },
  { id: 'silos', name: 'Силосы', kind: 'silos', x: -13, z: 115, w: 26, d: 26, h: 24 },
  { id: 'tower', name: 'Водонапорная башня', kind: 'tower', x: 95, z: 118, w: 10, d: 10, h: 30 },
];

export const OFFICE_FLOOR_H = 4.2;
/** Extra gap between office floors when the building is opened up. */
export const OFFICE_SPLIT = 7;

/** Podium (the model's base plate). */
export const podium = { x: 2.5, z: -5, w: 445, d: 310, h: 3, radius: 14 };

export interface RoadDef {
  /** Centre line, axis-aligned segments. */
  points: [number, number][];
  width: number;
  /** Dashed yellow centre marking. */
  marking: boolean;
}

export const roads: RoadDef[] = [
  {
    points: [
      [-155, -22],
      [205, -22],
    ],
    width: 10,
    marking: true,
  },
  {
    points: [
      [-155, 72],
      [205, 72],
    ],
    width: 10,
    marking: true,
  },
  {
    points: [
      [24, -22],
      [24, 155],
    ],
    width: 10,
    marking: true,
  },
  {
    points: [
      [-155, -22],
      [-155, 72],
    ],
    width: 10,
    marking: true,
  },
  {
    points: [
      [205, -127],
      [205, 72],
    ],
    width: 10,
    marking: true,
  },
  {
    points: [
      [135, -22],
      [135, 72],
    ],
    width: 9,
    marking: true,
  },
  {
    points: [
      [40, -127],
      [40, -22],
    ],
    width: 10,
    marking: true,
  },
  {
    points: [
      [40, -127],
      [205, -127],
    ],
    width: 10,
    marking: true,
  },
];

/** Paved areas: container yard, dock apron, truck parking. */
export const yard = { x0: 46, x1: 200, z0: -122, z1: -45 };
export const apron = { x0: -155, x1: 15, z0: -49, z1: -27 };
export const parking = { x0: -150, x1: -62, z0: 92, z1: 138 };

/** Container blocks in the yard: centres along z, rows of 40 ft boxes. */
export const containerBlocks = [-110, -84, -58];
export const CONTAINER = { l: 12.2, w: 2.44, h: 2.6 };
export const BAY_PITCH = 13.4;
export const ROW_PITCH = 2.9;
export const ROWS_PER_BLOCK = 6;
export const BAYS = 10;
export const BAY_X0 = 64;

/** Railway along the north edge. */
export const rail = { z: -146, x0: -222, x1: 228 };

/** Docks on the south face of the cross-dock. */
export const DOCKS = 16;

export function dockX(i: number): number {
  const b = buildings[0];
  const pitch = (b.w - 20) / (DOCKS - 1);
  return b.x - b.w / 2 + 10 + i * pitch;
}

/** Sensor pins: [x, z, height above ground]. The incident pin is the first one. */
export const pins: { id: string; x: number; z: number; y: number }[] = [
  { id: 'wh2-smoke', x: -96, z: 22, y: 12 },
  { id: 'crossdock-temp', x: -120, z: -78, y: 13 },
  { id: 'crossdock-door', x: -20, z: -66, y: 13 },
  { id: 'highbay-fill', x: -182, z: -70, y: 40 },
  { id: 'wh3-energy', x: -30, z: 34, y: 12 },
  { id: 'workshop-power', x: 70, z: 24, y: 12 },
  { id: 'office-access', x: 170, z: 30, y: 21 },
  { id: 'boiler-temp', x: -182, z: 30, y: 10 },
  { id: 'checkpoint-lpr', x: 37, z: 122, y: 4.5 },
  { id: 'yard-gps', x: 120, z: -84, y: 8 },
  { id: 'garage-energy', x: 165, z: 110, y: 8 },
  { id: 'silos-level', x: -13, z: 115, y: 24 },
];

/** Fill levels shown over the storage buildings in the analytics chapter. */
export const fillBars: { id: string; fill: number }[] = [
  { id: 'crossdock', fill: 0.82 },
  { id: 'highbay', fill: 0.93 },
  { id: 'wh2', fill: 0.64 },
  { id: 'wh3', fill: 0.47 },
];
export const BAR_MAX = 46;
