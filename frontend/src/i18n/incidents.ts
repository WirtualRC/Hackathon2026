import {
  IconBattery1,
  IconBuildingWarehouse,
  IconCarCrash,
  IconClockPause,
  IconDoor,
  IconDroplet,
  IconFlame,
  IconGauge,
  IconLock,
  IconPlugConnectedX,
  IconSmoking,
  IconTemperature,
  IconTruckOff,
  IconBolt,
  type Icon,
} from '@tabler/icons-react';
import type { IncidentType } from '../api/wsTypes';

export { incidentSeverityRu, incidentStatusRu, incidentTypeRu } from './enums';

/** Icon of each incident type (feed cards, incident page). */
export const incidentIcon: Record<IncidentType, Icon> = {
  unauthorized_access: IconLock,
  speeding: IconGauge,
  restricted_zone_entry: IconCarCrash,
  vehicle_idle: IconClockPause,
  temperature_out_of_range: IconTemperature,
  humidity_out_of_range: IconDroplet,
  smoke_detected: IconSmoking,
  fire: IconFlame,
  sensor_offline: IconPlugConnectedX,
  storage_overflow: IconBuildingWarehouse,
  unknown_vehicle: IconTruckOff,
  dock_gate_open_too_long: IconDoor,
  energy_spike: IconBolt,
  low_energy_level: IconBattery1,
};
