import { BoxGeometry, CylinderGeometry, MeshStandardMaterial } from 'three';
import type { VehicleType } from '../api/wsTypes';
import { vehicleColors } from '../theme';

// Procedural low-poly models. All face +X (heading 0 = east), origin at ground centre.
// Geometries and materials are module constants shared by every instance.

const box = (lx: number, h: number, wz: number) => new BoxGeometry(lx, h, wz);
const mat = (color: string, roughness = 0.6) => new MeshStandardMaterial({ color, roughness });

const WHEEL = new CylinderGeometry(0.45, 0.45, 0.35, 12).rotateX(Math.PI / 2);
const WHEEL_SMALL = new CylinderGeometry(0.28, 0.28, 0.25, 10).rotateX(Math.PI / 2);
const M_WHEEL = mat('#16191f', 0.9);
const M_GLASS = new MeshStandardMaterial({ color: '#1d2a3a', roughness: 0.2, metalness: 0.5 });
const M_STEEL = mat('#495057', 0.5);

const TRUCK = {
  cab: box(2.2, 2.8, 2.5),
  glass: box(0.1, 0.9, 2.2),
  cargo: box(7.4, 3.2, 2.5),
  chassis: box(9.8, 0.4, 2.2),
  mCab: mat(vehicleColors.truck),
  mCargo: mat('#ced4da', 0.7),
};

const FORKLIFT = {
  body: box(1.8, 1.1, 1.2),
  cage: box(1.0, 0.08, 1.1),
  post: box(0.06, 1.0, 0.06),
  mast: box(0.15, 2.3, 0.9),
  fork: box(1.1, 0.06, 0.12),
  m: mat(vehicleColors.forklift),
};

const ELECTROCAR = {
  body: box(3.0, 0.7, 1.5),
  roof: box(1.8, 0.06, 1.4),
  post: box(0.06, 1.0, 0.06),
  seat: box(1.2, 0.3, 1.3),
  m: mat(vehicleColors.electrocar),
};

const CAR = {
  body: box(4.5, 0.75, 1.8),
  cabin: box(2.4, 0.6, 1.6),
  m: mat(vehicleColors.car, 0.35),
};

function Wheels({
  xs,
  z,
  y,
  small = false,
}: {
  xs: number[];
  z: number;
  y: number;
  small?: boolean;
}) {
  const g = small ? WHEEL_SMALL : WHEEL;
  return (
    <>
      {xs.flatMap((x) => [
        <mesh key={`${x}l`} geometry={g} material={M_WHEEL} position={[x, y, z]} />,
        <mesh key={`${x}r`} geometry={g} material={M_WHEEL} position={[x, y, -z]} />,
      ])}
    </>
  );
}

function Truck() {
  return (
    <group>
      <mesh geometry={TRUCK.chassis} material={M_STEEL} position={[0, 0.65, 0]} />
      <mesh geometry={TRUCK.cab} material={TRUCK.mCab} position={[3.8, 2.25, 0]} castShadow />
      <mesh geometry={TRUCK.glass} material={M_GLASS} position={[4.92, 2.9, 0]} />
      <mesh geometry={TRUCK.cargo} material={TRUCK.mCargo} position={[-1.15, 2.45, 0]} castShadow />
      <Wheels xs={[3.6, -2.4, -3.6]} z={1.1} y={0.45} />
    </group>
  );
}

function Forklift() {
  return (
    <group>
      <mesh geometry={FORKLIFT.body} material={FORKLIFT.m} position={[-0.2, 0.75, 0]} castShadow />
      <mesh geometry={FORKLIFT.cage} material={M_STEEL} position={[-0.2, 2.25, 0]} />
      {[
        [0.25, 0.5],
        [0.25, -0.5],
        [-0.65, 0.5],
        [-0.65, -0.5],
      ].map(([x, z]) => (
        <mesh
          key={`${x}${z}`}
          geometry={FORKLIFT.post}
          material={M_STEEL}
          position={[x, 1.75, z]}
        />
      ))}
      <mesh geometry={FORKLIFT.mast} material={M_STEEL} position={[0.8, 1.35, 0]} />
      <mesh geometry={FORKLIFT.fork} material={M_STEEL} position={[1.4, 0.2, 0.3]} />
      <mesh geometry={FORKLIFT.fork} material={M_STEEL} position={[1.4, 0.2, -0.3]} />
      <Wheels xs={[0.5, -0.8]} z={0.55} y={0.28} small />
    </group>
  );
}

function Electrocar() {
  return (
    <group>
      <mesh geometry={ELECTROCAR.body} material={ELECTROCAR.m} position={[0, 0.65, 0]} castShadow />
      <mesh geometry={ELECTROCAR.seat} material={M_STEEL} position={[0.1, 1.15, 0]} />
      {[
        [0.8, 0.65],
        [0.8, -0.65],
        [-0.8, 0.65],
        [-0.8, -0.65],
      ].map(([x, z]) => (
        <mesh
          key={`${x}${z}`}
          geometry={ELECTROCAR.post}
          material={M_STEEL}
          position={[x, 1.5, z]}
        />
      ))}
      <mesh geometry={ELECTROCAR.roof} material={ELECTROCAR.m} position={[0, 2.0, 0]} castShadow />
      <Wheels xs={[1.0, -1.0]} z={0.7} y={0.28} small />
    </group>
  );
}

function Car() {
  return (
    <group>
      <mesh geometry={CAR.body} material={CAR.m} position={[0, 0.7, 0]} castShadow />
      <mesh geometry={CAR.cabin} material={M_GLASS} position={[-0.3, 1.35, 0]} castShadow />
      <Wheels xs={[1.4, -1.4]} z={0.85} y={0.4} small />
    </group>
  );
}

export function VehicleModel({ type }: { type: VehicleType }) {
  switch (type) {
    case 'truck':
      return <Truck />;
    case 'forklift':
      return <Forklift />;
    case 'electrocar':
      return <Electrocar />;
    case 'car':
      return <Car />;
  }
}
