import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';

/** Horizontal distance between windows, metres. */
export const WINDOW_SPACING = 4;

let canvas: HTMLCanvasElement | null = null;
const cache = new Map<number, CanvasTexture>();

/** One window per tile: lit rectangle on black (used as an emissive map). */
function windowCanvas(): HTMLCanvasElement {
  if (canvas) return canvas;
  canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#fff';
  ctx.fillRect(16, 18, 32, 26);
  return canvas;
}

/**
 * Window grid for extruded walls. ExtrudeGeometry side UVs are in metres (u along the
 * wall, v = 1 − height), so repeat 1/spacing × 1/floorHeight gives one row per floor;
 * the offset aligns rows with floor boundaries.
 */
export function windowTexture(floorHeight: number): CanvasTexture {
  const cached = cache.get(floorHeight);
  if (cached) return cached;
  const t = new CanvasTexture(windowCanvas());
  t.colorSpace = SRGBColorSpace;
  t.wrapS = RepeatWrapping;
  t.wrapT = RepeatWrapping;
  t.repeat.set(1 / WINDOW_SPACING, 1 / floorHeight);
  t.offset.set(0, -1 / floorHeight);
  cache.set(floorHeight, t);
  return t;
}
