// GET /api/scene types: aliases over generated.ts (`npm run gen:api`), kept as a module so
// the scene code imports short names.
import type { components } from './generated';

type Schemas = components['schemas'];

/** [x, y] in metres, x east, y north. */
export type Point = [number, number];

export type SiteDTO = Schemas['SiteDTO'];
export type RoomDTO = Schemas['RoomDTO'];
export type BuildingDTO = Schemas['BuildingDTO'];
export type ZoneDTO = Schemas['ZoneDTO'];
export type RoadNodeDTO = Schemas['RoadNodeDTO'];
export type RoadNodeKind = RoadNodeDTO['kind'];
export type RoadsDTO = Schemas['RoadsDTO'];
export type SensorDTO = Schemas['SensorDTO'];
export type VehicleDTO = Schemas['VehicleDTO'];
export type EmployeeBriefDTO = Schemas['EmployeeBriefDTO'];
export type SceneDTO = Schemas['SceneDTO'];
