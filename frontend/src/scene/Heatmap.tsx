import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
  AdditiveBlending,
  DataTexture,
  LinearFilter,
  type MeshBasicMaterial,
  RGBAFormat,
} from 'three';
import { useSceneStore } from '../store/scene';
import { getSource } from '../store/source';
import { accumulateHeat, HEAT_CELL, heatColor } from './heatGrid';
import { TRACK_WINDOW_MS } from './Tracks';

const REFRESH_MS = 1000;

/** Vehicle traffic over the last 10 minutes as a coloured overlay on the ground. */
export function Heatmap() {
  const site = useSceneStore((s) => s.site);
  const cols = Math.ceil(site.width / HEAT_CELL);
  const rows = Math.ceil(site.height / HEAT_CELL);
  const texture = useMemo(() => {
    const t = new DataTexture(new Uint8Array(cols * rows * 4), cols, rows, RGBAFormat);
    t.magFilter = LinearFilter;
    t.minFilter = LinearFilter;
    t.needsUpdate = true;
    return t;
  }, [cols, rows]);
  const last = useRef(0);
  const material = useRef<MeshBasicMaterial>(null);
  useEffect(() => () => texture.dispose(), [texture]);

  useFrame(() => {
    const map = material.current?.map;
    const now = performance.now();
    if (!map || now - last.current < REFRESH_MS) return;
    last.current = now;
    const src = getSource();
    const since = src.now() - TRACK_WINDOW_MS;
    const tracks = [];
    for (const v of useSceneStore.getState().vehicles) tracks.push(src.vehicleTrack(v.id, since));
    const grid = accumulateHeat(tracks, site.width, site.height);
    const data = (map as DataTexture).image.data as Uint8Array;
    // Square root keeps rarely visited cells visible next to busy junctions.
    const norm = grid.max > 0 ? 1 / Math.sqrt(grid.max) : 0;
    for (let i = 0; i < grid.counts.length; i++) {
      const [r, g, b, a] = heatColor(Math.sqrt(grid.counts[i]) * norm);
      data.set([r, g, b, a], i * 4);
    }
    map.needsUpdate = true;
  });

  return (
    <mesh
      rotation-x={-Math.PI / 2}
      position={[site.width / 2, 0.25, -site.height / 2]}
      renderOrder={4}
      raycast={() => null}
    >
      <planeGeometry args={[site.width, site.height]} />
      <meshBasicMaterial
        ref={material}
        map={texture}
        transparent
        depthWrite={false}
        blending={AdditiveBlending}
        toneMapped={false}
      />
    </mesh>
  );
}
