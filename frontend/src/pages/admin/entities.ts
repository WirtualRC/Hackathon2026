// Admin sections as data: one generic table + form renders every reference entity.
import {
  accessLevelRu,
  buildingTypeRu,
  energyTypeRu,
  roomTypeRu,
  sensorTypeRu,
  shiftTypeRu,
  userRoleRu,
  vehicleTypeRu,
  zoneTypeRu,
} from '../../i18n/enums';

export type EntityKey =
  | 'buildings'
  | 'rooms'
  | 'zones'
  | 'vehicles'
  | 'employees'
  | 'access-groups'
  | 'sensors'
  | 'users';

/** A row as the REST API returns it. */
export type Row = { id: number } & Record<string, unknown>;

export type FieldKind =
  | { kind: 'text' }
  | { kind: 'password' }
  | { kind: 'number'; min?: number; max?: number; step?: number; nullable?: boolean }
  | { kind: 'select'; options: Record<string, string>; numeric?: boolean }
  | { kind: 'multiselect'; options: Record<string, string> }
  | { kind: 'ref'; entity: EntityKey; nullable?: boolean }
  | { kind: 'multiref'; entity: EntityKey }
  | { kind: 'polygon' }
  /** Two numeric fields edited as one point on the map. */
  | { kind: 'point'; x: string; y: string }
  | { kind: 'time' }
  | { kind: 'bool' }
  | { kind: 'color' }
  | { kind: 'json' };

export type FieldConfig = FieldKind & {
  name: string;
  label: string;
  required?: boolean;
  /** Required on create, optional on edit (empty = unchanged). */
  createOnly?: boolean;
  default?: unknown;
  description?: string;
};

export interface ColumnConfig {
  key: string;
  label: string;
  /** Enum labels for the raw value. */
  labels?: Record<string, string>;
  /** Show the referenced row's label instead of the id. */
  ref?: EntityKey;
}

export interface EntityConfig {
  key: EntityKey;
  title: string;
  /** Singular, for "Добавить …" / "Изменить …". */
  noun: string;
  endpoint: string;
  columns: ColumnConfig[];
  fields: FieldConfig[];
  label: (row: Row) => string;
}

const codeName = (row: Row) => `${String(row.code)} · ${String(row.name)}`;
const strings = (labels: Record<number, string>) =>
  Object.fromEntries(Object.entries(labels).map(([k, v]) => [String(k), v]));

const { gps: _gps, ...storedSensorTypes } = sensorTypeRu; // GPS is not a stored sensor

export const ENTITIES: EntityConfig[] = [
  {
    key: 'buildings',
    title: 'Здания',
    noun: 'здание',
    endpoint: '/api/buildings',
    label: codeName,
    columns: [
      { key: 'code', label: 'Код' },
      { key: 'name', label: 'Название' },
      { key: 'type', label: 'Тип', labels: buildingTypeRu },
      { key: 'floors', label: 'Этажей' },
    ],
    fields: [
      { name: 'code', label: 'Код', kind: 'text', required: true },
      { name: 'name', label: 'Название', kind: 'text', required: true },
      { name: 'type', label: 'Тип', kind: 'select', options: buildingTypeRu, required: true },
      { name: 'floors', label: 'Этажей', kind: 'number', min: 1, max: 50, default: 1 },
      {
        name: 'floor_height',
        label: 'Высота этажа, м',
        kind: 'number',
        min: 1,
        step: 0.1,
        default: 4,
      },
      { name: 'color', label: 'Цвет', kind: 'color', default: '#5b7083' },
      { name: 'footprint', label: 'Контур здания', kind: 'polygon', required: true },
    ],
  },
  {
    key: 'rooms',
    title: 'Помещения',
    noun: 'помещение',
    endpoint: '/api/rooms',
    label: codeName,
    columns: [
      { key: 'code', label: 'Код' },
      { key: 'name', label: 'Название' },
      { key: 'building_id', label: 'Здание', ref: 'buildings' },
      { key: 'floor', label: 'Этаж' },
      { key: 'type', label: 'Тип', labels: roomTypeRu },
    ],
    fields: [
      { name: 'building_id', label: 'Здание', kind: 'ref', entity: 'buildings', required: true },
      { name: 'floor', label: 'Этаж', kind: 'number', min: 1, default: 1 },
      { name: 'code', label: 'Код', kind: 'text', required: true },
      { name: 'name', label: 'Название', kind: 'text', required: true },
      { name: 'type', label: 'Тип', kind: 'select', options: roomTypeRu, required: true },
      { name: 'capacity', label: 'Вместимость, чел.', kind: 'number', min: 0, default: 0 },
      {
        name: 'access_level',
        label: 'Уровень доступа',
        kind: 'select',
        options: strings(accessLevelRu),
        numeric: true,
        default: 0,
      },
      { name: 'polygon', label: 'Контур помещения', kind: 'polygon', required: true },
    ],
  },
  {
    key: 'zones',
    title: 'Зоны',
    noun: 'зону',
    endpoint: '/api/zones',
    label: codeName,
    columns: [
      { key: 'code', label: 'Код' },
      { key: 'name', label: 'Название' },
      { key: 'type', label: 'Тип', labels: zoneTypeRu },
      { key: 'speed_limit', label: 'Лимит, км/ч' },
    ],
    fields: [
      { name: 'code', label: 'Код', kind: 'text', required: true },
      { name: 'name', label: 'Название', kind: 'text', required: true },
      { name: 'type', label: 'Тип', kind: 'select', options: zoneTypeRu, required: true },
      { name: 'floor', label: 'Этаж (0 — улица)', kind: 'number', min: 0, default: 0 },
      {
        name: 'speed_limit',
        label: 'Ограничение скорости, км/ч',
        kind: 'number',
        min: 1,
        nullable: true,
        default: null,
      },
      {
        name: 'allowed_vehicle_types',
        label: 'Разрешённый транспорт',
        kind: 'multiselect',
        options: vehicleTypeRu,
        default: [],
      },
      { name: 'polygon', label: 'Контур зоны', kind: 'polygon', required: true },
    ],
  },
  {
    key: 'vehicles',
    title: 'Транспорт',
    noun: 'транспорт',
    endpoint: '/api/vehicles',
    label: (row) => `${String(row.code)} · ${String(row.plate)}`,
    columns: [
      { key: 'code', label: 'Код' },
      { key: 'plate', label: 'Госномер' },
      { key: 'type', label: 'Тип', labels: vehicleTypeRu },
      { key: 'name', label: 'Модель' },
      { key: 'home_zone_id', label: 'Домашняя зона', ref: 'zones' },
    ],
    fields: [
      { name: 'code', label: 'Код', kind: 'text', required: true },
      { name: 'plate', label: 'Госномер', kind: 'text', required: true },
      { name: 'type', label: 'Тип', kind: 'select', options: vehicleTypeRu, required: true },
      { name: 'name', label: 'Модель', kind: 'text', required: true },
      { name: 'max_speed', label: 'Макс. скорость, км/ч', kind: 'number', min: 1, default: 40 },
      {
        name: 'energy_type',
        label: 'Энергия',
        kind: 'select',
        options: energyTypeRu,
        required: true,
      },
      {
        name: 'home_zone_id',
        label: 'Домашняя зона',
        kind: 'ref',
        entity: 'zones',
        nullable: true,
      },
    ],
  },
  {
    key: 'employees',
    title: 'Сотрудники',
    noun: 'сотрудника',
    endpoint: '/api/employees',
    label: (row) => String(row.full_name),
    columns: [
      { key: 'full_name', label: 'ФИО' },
      { key: 'position', label: 'Должность' },
      { key: 'department', label: 'Отдел' },
      { key: 'card_id', label: 'Карта' },
      { key: 'shift', label: 'Смена', labels: shiftTypeRu },
      { key: 'access_group_id', label: 'Группа доступа', ref: 'access-groups' },
    ],
    fields: [
      { name: 'full_name', label: 'ФИО', kind: 'text', required: true },
      { name: 'position', label: 'Должность', kind: 'text', default: '' },
      { name: 'department', label: 'Отдел', kind: 'text', default: '' },
      { name: 'card_id', label: 'Номер карты', kind: 'text', required: true },
      { name: 'shift', label: 'Смена', kind: 'select', options: shiftTypeRu, required: true },
      {
        name: 'access_group_id',
        label: 'Группа доступа',
        kind: 'ref',
        entity: 'access-groups',
        nullable: true,
      },
      {
        name: 'workplace_room_id',
        label: 'Рабочее место',
        kind: 'ref',
        entity: 'rooms',
        nullable: true,
      },
    ],
  },
  {
    key: 'access-groups',
    title: 'Группы доступа',
    noun: 'группу доступа',
    endpoint: '/api/access-groups',
    label: (row) => String(row.name),
    columns: [
      { key: 'name', label: 'Название' },
      { key: 'time_from', label: 'С' },
      { key: 'time_to', label: 'До' },
    ],
    fields: [
      { name: 'name', label: 'Название', kind: 'text', required: true },
      {
        name: 'time_from',
        label: 'Доступ с',
        kind: 'time',
        default: '00:00',
        description: 'Если «до» раньше «с», окно переходит через полночь',
      },
      { name: 'time_to', label: 'Доступ до', kind: 'time', default: '23:59' },
      {
        name: 'allowed_building_ids',
        label: 'Здания (вход)',
        kind: 'multiref',
        entity: 'buildings',
        default: [],
      },
      {
        name: 'allowed_room_ids',
        label: 'Помещения',
        kind: 'multiref',
        entity: 'rooms',
        default: [],
      },
    ],
  },
  {
    key: 'sensors',
    title: 'Датчики',
    noun: 'датчик',
    endpoint: '/api/sensors',
    label: codeName,
    columns: [
      { key: 'code', label: 'Код' },
      { key: 'name', label: 'Название' },
      { key: 'type', label: 'Тип', labels: sensorTypeRu },
      { key: 'building_id', label: 'Здание', ref: 'buildings' },
      { key: 'room_id', label: 'Помещение', ref: 'rooms' },
    ],
    fields: [
      { name: 'code', label: 'Код', kind: 'text', required: true },
      { name: 'name', label: 'Название', kind: 'text', required: true },
      { name: 'type', label: 'Тип', kind: 'select', options: storedSensorTypes, required: true },
      { name: 'building_id', label: 'Здание', kind: 'ref', entity: 'buildings', nullable: true },
      { name: 'room_id', label: 'Помещение', kind: 'ref', entity: 'rooms', nullable: true },
      { name: 'floor', label: 'Этаж (0 — улица)', kind: 'number', min: 0, default: 0 },
      { name: 'position', label: 'Положение', kind: 'point', x: 'x', y: 'y', required: true },
      {
        name: 'config',
        label: 'Настройки (JSON)',
        kind: 'json',
        default: {},
        description: 'Пороги и нормы, например {"min": 18, "max": 26}',
      },
    ],
  },
  {
    key: 'users',
    title: 'Пользователи',
    noun: 'пользователя',
    endpoint: '/api/users',
    label: (row) => String(row.login),
    columns: [
      { key: 'login', label: 'Логин' },
      { key: 'full_name', label: 'Имя' },
      { key: 'role', label: 'Роль', labels: userRoleRu },
      { key: 'is_active', label: 'Активен' },
    ],
    fields: [
      { name: 'login', label: 'Логин', kind: 'text', required: true },
      { name: 'full_name', label: 'Имя', kind: 'text', required: true },
      { name: 'role', label: 'Роль', kind: 'select', options: userRoleRu, required: true },
      {
        name: 'password',
        label: 'Пароль',
        kind: 'password',
        createOnly: true,
        description: 'При редактировании оставьте пустым, чтобы не менять',
      },
      { name: 'is_active', label: 'Активен', kind: 'bool', default: true },
    ],
  },
];

export const ENTITY_BY_KEY = new Map(ENTITIES.map((e) => [e.key, e]));
