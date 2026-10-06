// TS port of backend/app/core/presence.py `next_location` — keep both in sync.
import type { AccessEvent, AccessReaderRole } from '../api/wsTypes';
import { OUTDOOR_KEY } from '../api/wsTypes';

/** Presence-map key: String(room_id) or OUTDOOR_KEY; `null` = off site. */
export type LocationKey = string | null;

export interface PresenceWorld {
  readerRole: (sensorId: number) => AccessReaderRole | undefined;
  corridorOf: (buildingId: number, floor: number) => number | undefined;
  roomFloor: (roomId: number) => number | undefined;
}

/** Location after an access event. Denied events and unknown geometry keep `current`. */
export function nextLocation(
  current: LocationKey,
  event: AccessEvent,
  role: AccessReaderRole,
  world: Pick<PresenceWorld, 'corridorOf' | 'roomFloor'>,
): LocationKey {
  if (!event.granted) return current;
  const entering = event.direction === 'in';
  switch (role) {
    case 'turnstile':
      return entering ? OUTDOOR_KEY : null;
    case 'building_entrance': {
      if (!entering) return OUTDOOR_KEY;
      const corridor = world.corridorOf(event.building_id, 1);
      return corridor !== undefined ? String(corridor) : current;
    }
    case 'room': {
      if (event.room_id === null) return current;
      if (entering) return String(event.room_id);
      const floor = world.roomFloor(event.room_id);
      const corridor = floor !== undefined ? world.corridorOf(event.building_id, floor) : undefined;
      return corridor !== undefined ? String(corridor) : current;
    }
  }
}
