import { useMemo } from 'react';
import { BufferGeometry, Float32BufferAttribute } from 'three';
import { sceneColors } from '../theme';

const MARGIN = 200;
const GRID_STEP = 100;

interface GroundProps {
  width: number;
  height: number;
}

function buildGrid(width: number, height: number): BufferGeometry {
  const pts: number[] = [];
  const x0 = -MARGIN;
  const x1 = width + MARGIN;
  const y0 = -MARGIN;
  const y1 = height + MARGIN;
  for (let x = x0; x <= x1; x += GRID_STEP) pts.push(x, 0, -y0, x, 0, -y1);
  for (let y = y0; y <= y1; y += GRID_STEP) pts.push(x0, 0, -y, x1, 0, -y);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pts, 3));
  return g;
}

/** Dark ground with the site area slightly lighter and a faint 100 m grid. */
export function Ground({ width, height }: GroundProps) {
  const grid = useMemo(() => buildGrid(width, height), [width, height]);
  const cx = width / 2;
  const cz = -height / 2;

  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[cx, -0.05, cz]} receiveShadow>
        <planeGeometry args={[width + MARGIN * 2, height + MARGIN * 2]} />
        <meshStandardMaterial color={sceneColors.ground} roughness={1} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[cx, -0.02, cz]} receiveShadow>
        <planeGeometry args={[width, height]} />
        <meshStandardMaterial color={sceneColors.territory} roughness={1} />
      </mesh>
      <lineSegments geometry={grid} position-y={0.01}>
        <lineBasicMaterial color={sceneColors.grid} transparent opacity={0.35} />
      </lineSegments>
    </group>
  );
}
