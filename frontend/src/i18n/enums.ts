import type {
  AccessDirection,
  BuildingType,
  EnergyType,
  IncidentSeverity,
  IncidentStatus,
  IncidentType,
  RoomType,
  SensorStatus,
  SensorType,
  ShiftType,
  UserRole,
  VehicleStatus,
  VehicleType,
  ZoneType,
} from '../api/wsTypes';

// Russian UI names for every domain enum (PLAN.md §3).

export const buildingTypeRu: Record<BuildingType, string> = {
  warehouse: 'Склад',
  production: 'Производство',
  office: 'Офис',
  checkpoint: 'КПП',
  utility: 'Инженерное здание',
};

export const roomTypeRu: Record<RoomType, string> = {
  storage: 'Склад',
  cold_storage: 'Холодильная камера',
  server: 'Серверная',
  office: 'Кабинет',
  workshop: 'Цех / участок',
  corridor: 'Коридор',
  dock: 'Док',
};

export const zoneTypeRu: Record<ZoneType, string> = {
  restricted: 'Запретная зона',
  danger: 'Опасная зона',
  speed_limit: 'Ограничение скорости',
  parking: 'Парковка',
  loading: 'Зона погрузки',
};

export const vehicleTypeRu: Record<VehicleType, string> = {
  truck: 'Грузовик',
  forklift: 'Погрузчик',
  electrocar: 'Электрокар',
  car: 'Легковой автомобиль',
};

export const energyTypeRu: Record<EnergyType, string> = {
  fuel: 'Топливо',
  battery: 'Заряд',
};

export const vehicleStatusRu: Record<VehicleStatus, string> = {
  moving: 'В движении',
  idle: 'Стоит',
  loading: 'Погрузка',
  // The simulator reports off-site trucks as offline.
  offline: 'Вне территории',
};

export const sensorTypeRu: Record<SensorType, string> = {
  gps: 'GPS-трекер',
  access_reader: 'Считыватель СКУД',
  climate: 'Климат',
  storage_fill: 'Заполненность склада',
  smoke: 'Дымовой датчик',
  lpr_camera: 'Камера КПП',
  dock_gate: 'Ворота дока',
  energy_meter: 'Электросчётчик',
};

export const sensorStatusRu: Record<SensorStatus, string> = {
  ok: 'Норма',
  warning: 'Внимание',
  alarm: 'Тревога',
  offline: 'Нет связи',
};

export const incidentTypeRu: Record<IncidentType, string> = {
  unauthorized_access: 'Несанкционированный доступ',
  speeding: 'Превышение скорости',
  restricted_zone_entry: 'Въезд в запретную зону',
  vehicle_idle: 'Простой транспорта',
  temperature_out_of_range: 'Температура вне нормы',
  humidity_out_of_range: 'Влажность вне нормы',
  smoke_detected: 'Обнаружен дым',
  fire: 'Пожар',
  sensor_offline: 'Датчик не отвечает',
  storage_overflow: 'Переполнение склада',
  unknown_vehicle: 'Неизвестный автомобиль',
  dock_gate_open_too_long: 'Ворота дока открыты слишком долго',
  energy_spike: 'Скачок энергопотребления',
  low_energy_level: 'Низкий заряд / топливо',
};

export const incidentSeverityRu: Record<IncidentSeverity, string> = {
  info: 'Информация',
  warning: 'Предупреждение',
  critical: 'Критический',
};

export const incidentStatusRu: Record<IncidentStatus, string> = {
  new: 'Новый',
  acknowledged: 'В работе',
  resolved: 'Закрыт',
};

export const userRoleRu: Record<UserRole, string> = {
  admin: 'Администратор',
  dispatcher: 'Диспетчер',
  security: 'Служба безопасности',
};

export const accessDirectionRu: Record<AccessDirection, string> = {
  in: 'Вход',
  out: 'Выход',
};

export const shiftTypeRu: Record<ShiftType, string> = {
  day: 'Дневная',
  night: 'Ночная',
  office: 'Офисная',
};

/** Room access level (0–2). */
export const accessLevelRu: Record<number, string> = {
  0: 'Общий',
  1: 'Только персонал',
  2: 'Особый режим',
};
