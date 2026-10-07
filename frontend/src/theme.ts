import { createTheme } from '@mantine/core';
import type {
  BuildingType,
  IncidentSeverity,
  RoomType,
  SensorStatus,
  VehicleStatus,
  VehicleType,
  ZoneType,
} from './api/wsTypes';

export const theme = createTheme({
  primaryColor: 'cyan',
  fontFamily: 'Inter Variable, sans-serif',
  headings: { fontFamily: 'Inter Variable, sans-serif' },
  defaultRadius: 'md',
});

/** Scene palette shared by the 3D scene and widgets. */
export const sceneColors = {
  background: '#0b0e14',
  ground: '#10151c',
  territory: '#1c2430',
  grid: '#3a4658',
  fog: '#0b0e14',
} as const;

export const roadColors = {
  surface: '#2b3340',
  marking: '#8c96a6',
} as const;

/** Fallback when a building has no explicit `color`. */
export const buildingTypeColors: Record<BuildingType, string> = {
  warehouse: '#5b7083',
  production: '#6e6390',
  office: '#4f7f8f',
  checkpoint: '#8f8152',
  utility: '#8a6060',
};

export const zoneColors: Record<ZoneType, string> = {
  danger: '#fa5252',
  restricted: '#fd7e14',
  loading: '#4dabf7',
  parking: '#868e96',
  speed_limit: '#fcc419',
};

export const vehicleColors: Record<VehicleType, string> = {
  truck: '#e8590c',
  forklift: '#fab005',
  electrocar: '#12b886',
  car: '#4c6ef5',
};

/** Vehicle states: KPI donut and analytics utilization share these. */
export const vehicleStatusColors: Record<VehicleStatus, string> = {
  moving: '#40c057',
  idle: '#fab005',
  loading: '#339af0',
  offline: '#5c636a',
};

export const sensorStatusColors: Record<SensorStatus, string> = {
  ok: '#2f9e44',
  warning: '#f59f00',
  alarm: '#e03131',
  offline: '#5c636a',
};

export const severityColors: Record<IncidentSeverity, string> = {
  info: '#4dabf7',
  warning: '#f59f00',
  critical: '#e03131',
};

/** Room floor colours in building mode. */
export const roomTypeColors: Record<RoomType, string> = {
  storage: '#3d5670',
  cold_storage: '#2f6585',
  server: '#5c4485',
  office: '#3f6e5c',
  workshop: '#6e5d3f',
  corridor: '#272d36',
  dock: '#4d5361',
};

/** People colours by department (unknown departments are grey). */
export const departmentColors: Record<string, string> = {
  Склад: '#fab005',
  Производство: '#ff922b',
  Администрация: '#4dabf7',
  ОТК: '#38d9a9',
  ИТ: '#9775fa',
  Охрана: '#ff6b6b',
  Транспорт: '#a9e34b',
};
export const DEFAULT_PERSON_COLOR = '#ced4da';

/** Default site size until the scene is loaded (PLAN.md §3.1). */
export const DEFAULT_SITE = { name: '', width: 600, height: 400 } as const;
