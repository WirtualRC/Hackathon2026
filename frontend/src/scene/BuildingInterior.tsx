import { useEffect, useMemo } from 'react';
import { Color } from 'three';
import type { BuildingDTO, RoomDTO } from '../api/sceneTypes';
import { floorKey, useSceneStore } from '../store/scene';
import { useSourceVersion } from '../store/source';
import { useUiStore } from '../store/ui';
import { roomTypeColors } from '../theme';
import { SELECTION_COLOR } from './Building';
import { floorElevation } from './coords';
import { hoverHandlers, selectOnClick } from './cursor';
import { extrudePolygon, flatPolygon } from './geometry';
import { wallGeometry, wallSegments } from './walls';

export const WALL_HEIGHT = 2.6;
const WALL_THICKNESS = 0.2;
const SLAB = 0.3;
const HOVER = new Color('#2b4a66');
const SELECTED = new Color(SELECTION_COLOR).multiplyScalar(0.45);
const NONE = new Color('#000000');

const FULL = new Color('#e03131');

/** `occupancy` (people / capacity) tints the floor towards red when the heatmap is on. */
function RoomFloor({ room, y, occupancy }: { room: RoomDTO; y: number; occupancy: number | null }) {
  const geometry = useMemo(() => flatPolygon(room.polygon), [room.polygon]);
  const ref = useMemo(() => ({ kind: 'room' as const, id: room.id }), [room.id]);
  const hover = useMemo(() => hoverHandlers(ref), [ref]);
  const hovered = useUiStore((s) => s.hovered?.kind === 'room' && s.hovered.id === room.id);
  const selected = useUiStore((s) => s.selected?.kind === 'room' && s.selected.id === room.id);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const color = useMemo(() => {
    const c = new Color(roomTypeColors[room.type]);
    return occupancy === null ? c : c.lerp(FULL, Math.min(1, occupancy) * 0.85);
  }, [room.type, occupancy]);

  return (
    <mesh
      geometry={geometry}
      position-y={y}
      receiveShadow
      userData={ref}
      onClick={selectOnClick(ref)}
      {...hover}
    >
      <meshStandardMaterial
        color={color}
        roughness={0.9}
        emissive={selected ? SELECTED : hovered ? HOVER : NONE}
      />
    </mesh>
  );
}

/** Room floors tinted by occupancy; only this part re-renders with live data (1 Hz). */
function OccupancyFloors({ rooms, y }: { rooms: RoomDTO[]; y: number }) {
  const { source } = useSourceVersion(1000);
  const presence = source.presence();
  return (
    <>
      {rooms.map((r) => (
        <RoomFloor
          key={r.id}
          room={r}
          y={y}
          occupancy={r.capacity > 0 ? (presence.get(String(r.id))?.length ?? 0) / r.capacity : null}
        />
      ))}
    </>
  );
}

/**
 * Focused building in layers: thin slabs for floors below the active one, then the active
 * floor with coloured room floors and merged walls. Roof and upper floors are hidden.
 */
export function BuildingInterior({ building }: { building: BuildingDTO }) {
  const activeFloor = useUiStore((s) => s.activeFloor);
  const rooms = useSceneStore((s) =>
    s.roomsByBuildingFloor.get(floorKey(building.id, activeFloor)),
  );
  const fh = building.floor_height;
  const elevation = floorElevation(activeFloor, fh);
  const heat = useUiStore((s) => s.layers.heatmap);

  const slab = useMemo(() => extrudePolygon(building.footprint, SLAB), [building.footprint]);
  const walls = useMemo(
    () =>
      rooms
        ? wallGeometry(
            wallSegments(rooms.map((r) => r.polygon)),
            WALL_HEIGHT,
            WALL_THICKNESS,
            elevation,
          )
        : null,
    [rooms, elevation],
  );
  useEffect(() => () => slab.dispose(), [slab]);
  useEffect(() => () => walls?.dispose(), [walls]);

  const below = Array.from({ length: activeFloor - 1 }, (_, i) => i + 1);

  return (
    <group>
      {below.map((f) => (
        <mesh
          key={f}
          geometry={slab}
          position-y={floorElevation(f, fh) - SLAB}
          raycast={() => null}
        >
          <meshStandardMaterial color="#3a4352" transparent opacity={0.35} depthWrite={false} />
        </mesh>
      ))}
      {/* Active floor slab (its top is the floor level). */}
      <mesh geometry={slab} position-y={elevation - SLAB} receiveShadow raycast={() => null}>
        <meshStandardMaterial color="#1f252e" roughness={1} />
      </mesh>
      {rooms &&
        (heat ? (
          <OccupancyFloors rooms={rooms} y={elevation + 0.02} />
        ) : (
          rooms.map((r) => <RoomFloor key={r.id} room={r} y={elevation + 0.02} occupancy={null} />)
        ))}
      {walls && (
        <mesh geometry={walls} castShadow receiveShadow raycast={() => null}>
          <meshStandardMaterial color="#c3ccd8" roughness={0.8} />
        </mesh>
      )}
    </group>
  );
}
