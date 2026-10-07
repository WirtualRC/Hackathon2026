// TEMP: hand-written mirror of GET /api/scene (tasks/A-backend.md, A-04) until the
// endpoint exists. Replace with aliases from generated.ts after `npm run gen:api`.
import type {
  BuildingType,
  EnergyType,
  RoomType,
  SensorType,
  VehicleType,
  ZoneType,
} from './wsTypes';

/** [x, y] in metres, x east, y north. */
export type Point = [number, number];

export interface SiteDTO {
  name: string;
  width: number;
  height: number;
}

export interface RoomDTO {
  id: number;
  building_id: number;
  floor: number;
  code: string;
  name: string;
  type: RoomType;
  polygon: Point[];
  capacity: number;
  access_level: number;
}

export interface BuildingDTO {
  id: number;
  code: string;
  name: string;
  type: BuildingType;
  footprint: Point[];
  floors: number;
  floor_height: number;
  color: string;
  rooms: RoomDTO[];
}

export interface ZoneDTO {
  id: number;
  /** Road nodes of kind `parking` reference zones by this code. */
  code: string;
  name: string;
  type: ZoneType;
  polygon: Point[];
  floor: number;
  speed_limit: number | null;
  allowed_vehicle_types: VehicleType[];
}

export type RoadNodeKind =
  'junction' | 'gate_outside' | 'gate' | 'dock' | 'parking' | 'charger' | 'entrance';

export interface RoadNodeDTO {
  id: string;
  x: number;
  y: number;
  kind: RoadNodeKind;
  ref: string | null;
}

export interface RoadsDTO {
  nodes: RoadNodeDTO[];
  edges: [string, string][];
}

export interface SensorDTO {
  id: number;
  code: string;
  type: SensorType;
  name: string;
  building_id: number | null;
  room_id: number | null;
  x: number;
  y: number;
  floor: number;
  config: Record<string, unknown>;
}

export interface VehicleDTO {
  id: number;
  code: string;
  plate: string;
  type: VehicleType;
  name: string;
  max_speed: number;
  energy_type: EnergyType;
  home_zone_id: number | null;
}

export interface EmployeeBriefDTO {
  id: number;
  full_name: string;
  position: string;
  department: string;
}

export interface SceneDTO {
  site: SiteDTO;
  buildings: BuildingDTO[];
  zones: ZoneDTO[];
  roads: RoadsDTO;
  sensors: SensorDTO[];
  vehicles: VehicleDTO[];
  employees: EmployeeBriefDTO[];
}
