import type { IncidentDTO } from '../api/wsTypes';
import { useUiStore } from '../store/ui';

/** Selects the most specific object of an incident and flies the camera there. */
export function focusIncident(inc: IncidentDTO): void {
  const ui = useUiStore.getState();
  if (inc.vehicle_id !== null) ui.focusObject({ kind: 'vehicle', id: inc.vehicle_id });
  else if (inc.sensor_id !== null) ui.focusObject({ kind: 'sensor', id: inc.sensor_id });
  else if (inc.room_id !== null) ui.focusObject({ kind: 'room', id: inc.room_id });
  else if (inc.building_id !== null) ui.focusObject({ kind: 'building', id: inc.building_id });
  else if (inc.x !== null && inc.y !== null) ui.flyTo({ x: inc.x, y: inc.y, distance: 60 });
}
