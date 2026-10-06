import { IconUser } from '@tabler/icons-react';
import { useMemo } from 'react';
import type { RoomDTO } from '../api/sceneTypes';
import { centroid } from '../lib/polygon';
import { floorKey, useSceneStore } from '../store/scene';
import { useSourceVersion } from '../store/source';
import { useUiStore } from '../store/ui';
import { floorElevation } from './coords';
import classes from './labels.module.css';
import { useScreenAnchor } from './screenLabels';
import { WALL_HEIGHT } from './BuildingInterior';

function RoomLabel({ room, y, people }: { room: RoomDTO; y: number; people: number }) {
  const [cx, cy] = useMemo(() => centroid(room.polygon), [room.polygon]);
  const { ref } = useScreenAnchor(cx, y, -cy);
  return (
    <div ref={ref} className={classes.label} style={{ fontSize: 11, padding: '2px 6px' }}>
      <span className={classes.name} style={{ color: 'var(--mantine-color-gray-2)' }}>
        {room.name}
      </span>
      {people > 0 && (
        <span className={classes.badgePeople}>
          <IconUser size={10} />
          {people}
        </span>
      )}
    </div>
  );
}

/** Names and occupancy of rooms on the active floor (building mode only). */
export function RoomLabels() {
  const focused = useUiStore((s) => s.focusedBuildingId);
  const floor = useUiStore((s) => s.activeFloor);
  const building = useSceneStore((s) =>
    focused !== null ? s.buildingsById.get(focused) : undefined,
  );
  const rooms = useSceneStore((s) =>
    focused !== null ? s.roomsByBuildingFloor.get(floorKey(focused, floor)) : undefined,
  );
  const { source } = useSourceVersion(1000);
  if (!building || !rooms) return null;
  const y = floorElevation(floor, building.floor_height) + WALL_HEIGHT + 1;
  const presence = source.presence();
  return (
    <>
      {rooms
        .filter((r) => r.type !== 'corridor')
        .map((r) => (
          <RoomLabel key={r.id} room={r} y={y} people={presence.get(String(r.id))?.length ?? 0} />
        ))}
    </>
  );
}
