// Mirror of backend/app/schemas/ws.py — change both in one commit.
// Enum values mirror backend/app/models/enums.py (checked by backend/tests/test_contract_sync.py).
// All timestamps are epoch milliseconds.

// ---- Enums ----

export type BuildingType = 'warehouse' | 'production' | 'office' | 'checkpoint' | 'utility';

export type RoomType =
  'storage' | 'cold_storage' | 'server' | 'office' | 'workshop' | 'corridor' | 'dock';

export type ZoneType = 'restricted' | 'danger' | 'speed_limit' | 'parking' | 'loading';

export type VehicleType = 'truck' | 'forklift' | 'electrocar' | 'car';

export type EnergyType = 'fuel' | 'battery';

export type VehicleStatus = 'moving' | 'idle' | 'loading' | 'offline';

export type SensorType =
  | 'gps'
  | 'access_reader'
  | 'climate'
  | 'storage_fill'
  | 'smoke'
  | 'lpr_camera'
  | 'dock_gate'
  | 'energy_meter';

export type SensorStatus = 'ok' | 'warning' | 'alarm' | 'offline';

export type IncidentType =
  | 'unauthorized_access'
  | 'speeding'
  | 'restricted_zone_entry'
  | 'vehicle_idle'
  | 'temperature_out_of_range'
  | 'humidity_out_of_range'
  | 'smoke_detected'
  | 'fire'
  | 'sensor_offline'
  | 'storage_overflow'
  | 'unknown_vehicle'
  | 'dock_gate_open_too_long'
  | 'energy_spike'
  | 'low_energy_level';

export type IncidentSeverity = 'info' | 'warning' | 'critical';

export type IncidentStatus = 'new' | 'acknowledged' | 'resolved';

export type UserRole = 'admin' | 'dispatcher' | 'security';

export type AccessDirection = 'in' | 'out';

export type ShiftType = 'day' | 'night' | 'office';

export type AccessReaderRole = 'turnstile' | 'building_entrance' | 'room';

export type ConfigEntity =
  'building' | 'room' | 'zone' | 'vehicle' | 'employee' | 'access_group' | 'sensor' | 'user';

export type IncidentAction = 'created' | 'updated';

/** Presence map key for people on the site but outside any building. */
export const OUTDOOR_KEY = 'outdoor';

// ---- State DTOs ----

export interface VehicleState {
  id: number;
  x: number;
  y: number;
  floor: number;
  heading: number;
  speed: number;
  energy_level: number;
  status: VehicleStatus;
}

export interface SensorState {
  id: number;
  value: number | null;
  payload: Record<string, unknown>;
  status: SensorStatus;
}

export interface AccessEvent {
  ts: number;
  employee_id: number;
  card_id: string;
  sensor_id: number;
  room_id: number | null;
  building_id: number;
  direction: AccessDirection;
  granted: boolean;
}

export interface CheckpointEvent {
  ts: number;
  sensor_id: number;
  plate: string;
  vehicle_id: number | null;
  direction: AccessDirection;
  recognized: boolean;
  allowed: boolean;
}

export interface IncidentComment {
  user_id: number;
  user_name: string;
  ts: number;
  text: string;
}

export interface IncidentDTO {
  id: number;
  type: IncidentType;
  severity: IncidentSeverity;
  status: IncidentStatus;
  started_at: number;
  acknowledged_at: number | null;
  resolved_at: number | null;
  dedup_key: string;
  building_id: number | null;
  room_id: number | null;
  x: number | null;
  y: number | null;
  floor: number | null;
  vehicle_id: number | null;
  employee_id: number | null;
  sensor_id: number | null;
  title: string;
  details: Record<string, unknown>;
  assignee_user_id: number | null;
  comments: IncidentComment[];
}

// ---- Messages ----

export interface SnapshotMessage {
  type: 'snapshot';
  ts: number;
  vehicles: VehicleState[];
  sensors: SensorState[];
  /** Keys are String(room_id) plus OUTDOOR_KEY; values are employee ids. */
  presence: Record<string, number[]>;
  /** Open incidents only. */
  incidents: IncidentDTO[];
}

export interface TickMessage {
  type: 'tick';
  ts: number;
  /** All vehicles. */
  vehicles: VehicleState[];
  /** Only sensors whose state changed since the previous tick. */
  sensors: SensorState[];
}

export interface AccessMessage {
  type: 'access';
  event: AccessEvent;
}

export interface CheckpointMessage {
  type: 'checkpoint';
  event: CheckpointEvent;
}

export interface IncidentMessage {
  type: 'incident';
  action: IncidentAction;
  incident: IncidentDTO;
}

export interface ConfigChangedMessage {
  type: 'config_changed';
  entity: ConfigEntity;
}

export type WsMessage =
  | SnapshotMessage
  | TickMessage
  | AccessMessage
  | CheckpointMessage
  | IncidentMessage
  | ConfigChangedMessage;

export type WsMessageType = WsMessage['type'];
