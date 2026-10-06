import {
  type Icon,
  IconBolt,
  IconCamera,
  IconFlame,
  IconId,
  IconMapPin,
  IconPackages,
  IconTemperature,
  IconTruckLoading,
} from '@tabler/icons-react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CanvasTexture, SRGBColorSpace } from 'three';
import type { SensorStatus, SensorType } from '../api/wsTypes';
import { sensorStatusColors } from '../theme';

// Sensor icon textures: status-coloured disc + white Tabler pictogram, drawn on a canvas.
// Icons are local (no network); textures are cached per (type, status).

export const SENSOR_ICONS: Record<SensorType, Icon> = {
  gps: IconMapPin,
  access_reader: IconId,
  climate: IconTemperature,
  storage_fill: IconPackages,
  smoke: IconFlame,
  lpr_camera: IconCamera,
  dock_gate: IconTruckLoading,
  energy_meter: IconBolt,
};

const SIZE = 128;
const ICON = 70;
const cache = new Map<string, CanvasTexture>();

function svgMarkup(icon: Icon): string {
  const svg = renderToStaticMarkup(
    createElement(icon, { size: ICON, color: '#ffffff', stroke: 2.2 }),
  );
  return svg.includes('xmlns')
    ? svg
    : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
}

export function sensorIconTexture(type: SensorType, status: SensorStatus): CanvasTexture {
  const key = `${type}:${status}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d')!;
  ctx.beginPath();
  ctx.arc(SIZE / 2, SIZE / 2, SIZE / 2 - 6, 0, Math.PI * 2);
  ctx.fillStyle = sensorStatusColors[status];
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.stroke();

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  const img = new Image();
  img.onload = () => {
    ctx.drawImage(img, (SIZE - ICON) / 2, (SIZE - ICON) / 2, ICON, ICON);
    texture.needsUpdate = true;
  };
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup(SENSOR_ICONS[type]))}`;
  cache.set(key, texture);
  return texture;
}

let ring: CanvasTexture | null = null;

/** Soft red ring for the alarm pulse. */
export function alarmRingTexture(): CanvasTexture {
  if (ring) return ring;
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(SIZE / 2, SIZE / 2, SIZE * 0.25, SIZE / 2, SIZE / 2, SIZE / 2);
  g.addColorStop(0, 'rgba(255, 60, 60, 0)');
  g.addColorStop(0.6, 'rgba(255, 60, 60, 0.85)');
  g.addColorStop(1, 'rgba(255, 60, 60, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, SIZE, SIZE);
  ring = new CanvasTexture(canvas);
  ring.colorSpace = SRGBColorSpace;
  return ring;
}
