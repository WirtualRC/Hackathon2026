import { create } from 'zustand';
import type {
  BuildingDTO,
  EmployeeBriefDTO,
  RoadsDTO,
  RoomDTO,
  SceneDTO,
  SensorDTO,
  SiteDTO,
  VehicleDTO,
  ZoneDTO,
} from '../api/sceneTypes';
import type { AccessReaderRole } from '../api/wsTypes';
import { queryClient } from '../app/queryClient';
import { DEFAULT_SITE } from '../theme';

export const SCENE_QUERY_KEY = ['scene'] as const;

/** Key for per-floor lookups. */
export const floorKey = (buildingId: number, floor: number): string => `${buildingId}:${floor}`;

export interface SceneIndex {
  site: SiteDTO;
  buildings: BuildingDTO[];
  buildingsById: Map<number, BuildingDTO>;
  roomsById: Map<number, RoomDTO>;
  roomsByBuildingFloor: Map<string, RoomDTO[]>;
  /** (building, floor) -> corridor room id; used by presence transitions. */
  corridorByBuildingFloor: Map<string, number>;
  sensors: SensorDTO[];
  sensorsById: Map<number, SensorDTO>;
  sensorsByBuilding: Map<number, SensorDTO[]>;
  /** access_reader sensor id -> role from its config. */
  readerRoles: Map<number, AccessReaderRole>;
  vehicles: VehicleDTO[];
  vehiclesById: Map<number, VehicleDTO>;
  employeesById: Map<number, EmployeeBriefDTO>;
  zones: ZoneDTO[];
  roads: RoadsDTO;
}

interface SceneState extends SceneIndex {
  loaded: boolean;
  /** Bumped on every reload so memoised geometry can be rebuilt. */
  version: number;
  setScene: (dto: SceneDTO) => void;
  invalidate: () => void;
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

const READER_ROLES = new Set<string>(['turnstile', 'building_entrance', 'room']);

export function indexScene(dto: SceneDTO): SceneIndex {
  const roomsById = new Map<number, RoomDTO>();
  const roomsByBuildingFloor = new Map<string, RoomDTO[]>();
  const corridorByBuildingFloor = new Map<string, number>();
  for (const b of dto.buildings) {
    for (const r of b.rooms) {
      roomsById.set(r.id, r);
      push(roomsByBuildingFloor, floorKey(b.id, r.floor), r);
      if (r.type === 'corridor') corridorByBuildingFloor.set(floorKey(b.id, r.floor), r.id);
    }
  }

  const sensorsByBuilding = new Map<number, SensorDTO[]>();
  const readerRoles = new Map<number, AccessReaderRole>();
  for (const s of dto.sensors) {
    if (s.building_id !== null) push(sensorsByBuilding, s.building_id, s);
    const role = s.config.role;
    if (s.type === 'access_reader' && typeof role === 'string' && READER_ROLES.has(role)) {
      readerRoles.set(s.id, role as AccessReaderRole);
    }
  }

  return {
    site: dto.site,
    buildings: dto.buildings,
    buildingsById: new Map(dto.buildings.map((b) => [b.id, b])),
    roomsById,
    roomsByBuildingFloor,
    corridorByBuildingFloor,
    sensors: dto.sensors,
    sensorsById: new Map(dto.sensors.map((s) => [s.id, s])),
    sensorsByBuilding,
    readerRoles,
    vehicles: dto.vehicles,
    vehiclesById: new Map(dto.vehicles.map((v) => [v.id, v])),
    employeesById: new Map(dto.employees.map((e) => [e.id, e])),
    zones: dto.zones,
    roads: dto.roads,
  };
}

export const useSceneStore = create<SceneState>()((set) => ({
  ...indexScene({
    site: DEFAULT_SITE,
    buildings: [],
    zones: [],
    roads: { nodes: [], edges: [] },
    sensors: [],
    vehicles: [],
    employees: [],
  }),
  loaded: false,
  version: 0,
  setScene: (dto) => set((s) => ({ ...indexScene(dto), loaded: true, version: s.version + 1 })),
  invalidate: () => {
    void queryClient.invalidateQueries({ queryKey: SCENE_QUERY_KEY });
  },
}));

if (import.meta.env.DEV) {
  (window as unknown as { __scene: typeof useSceneStore }).__scene = useSceneStore;
}
