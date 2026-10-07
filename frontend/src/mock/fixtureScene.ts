// Dev-only fixture world shaped like GET /api/scene. Mirrors the layout described in
// tasks/B-simulation.md (B-01) so the scene looks similar once the real seed exists.
import type {
  BuildingDTO,
  EmployeeBriefDTO,
  Point,
  RoadNodeDTO,
  RoadNodeKind,
  RoomDTO,
  SceneDTO,
  SensorDTO,
  VehicleDTO,
  ZoneDTO,
} from '../api/sceneTypes';
import type { AccessReaderRole, BuildingType, RoomType, VehicleType } from '../api/wsTypes';
import { mulberry32, pick, randInt, type Rng } from './random';

// ---------------------------------------------------------------- geometry helpers

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const rectPoly = ({ x0, y0, x1, y1 }: Rect): Point[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

const rectCenter = (r: Rect): Point => [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2];

type Side = 'n' | 's' | 'e' | 'w';

// ---------------------------------------------------------------- building specs

interface RoomSpec {
  type: RoomType;
  name: string;
}

interface FloorSpec {
  /** Rooms on the low side of the corridor (smaller y, or smaller x for tall buildings). */
  low: RoomSpec[];
  high: RoomSpec[];
}

interface BuildingSpec {
  code: string;
  name: string;
  type: BuildingType;
  rect: Rect;
  floorHeight: number;
  corridor: number;
  entrance: Side;
  floors: FloorSpec[];
}

const r = (type: RoomType, name: string): RoomSpec => ({ type, name });
const offices = (...names: string[]) => names.map((n) => r('office', n));

const BUILDING_COLORS: Record<BuildingType, string> = {
  warehouse: '#5b7083',
  production: '#6e6390',
  office: '#4f7f8f',
  checkpoint: '#8f8152',
  utility: '#8a6060',
};

const BUILDINGS: BuildingSpec[] = [
  {
    code: 'CP-1',
    name: 'КПП главный',
    type: 'checkpoint',
    rect: { x0: 272, y0: 30, x1: 292, y1: 44 },
    floorHeight: 4,
    corridor: 3,
    entrance: 's',
    floors: [{ low: offices('Пост охраны'), high: offices('Комната досмотра') }],
  },
  {
    code: 'ADM-1',
    name: 'Административный корпус',
    type: 'office',
    rect: { x0: 45, y0: 240, x1: 135, y1: 310 },
    floorHeight: 3.6,
    corridor: 4,
    entrance: 's',
    floors: [
      {
        low: [...offices('Приёмная', 'Бухгалтерия'), r('server', 'Серверная')],
        high: offices('Отдел кадров', 'Переговорная', 'Отдел логистики'),
      },
      {
        low: offices('Отдел продаж', 'Отдел закупок', 'Плановый отдел'),
        high: offices('ИТ-отдел', 'Юридический отдел', 'Переговорная 2'),
      },
      {
        low: offices('Кабинет директора', 'Приёмная директора'),
        high: offices('Зал совещаний', 'Финансовый отдел'),
      },
    ],
  },
  {
    code: 'LAB-1',
    name: 'Лаборатория ОТК',
    type: 'office',
    rect: { x0: 150, y0: 230, x1: 185, y1: 300 },
    floorHeight: 3.6,
    corridor: 3,
    entrance: 's',
    floors: [
      {
        low: offices('Лаборатория ОТК', 'Химическая лаборатория'),
        high: [r('office', 'Испытательная'), r('storage', 'Склад образцов')],
      },
      { low: offices('Метрология', 'Кабинет начальника ОТК'), high: offices('Архив') },
    ],
  },
  {
    code: 'WH-1',
    name: 'Склад готовой продукции',
    type: 'warehouse',
    rect: { x0: 50, y0: 80, x1: 170, y1: 150 },
    floorHeight: 10,
    corridor: 8,
    entrance: 'n',
    floors: [
      {
        low: [r('dock', 'Док 1'), r('dock', 'Док 2'), r('dock', 'Док 3')],
        high: [
          r('storage', 'Зона хранения A'),
          r('storage', 'Зона хранения B'),
          r('storage', 'Зона хранения C'),
        ],
      },
    ],
  },
  {
    code: 'WH-2',
    name: 'Склад сырья',
    type: 'warehouse',
    rect: { x0: 225, y0: 100, x1: 375, y1: 170 },
    floorHeight: 10,
    corridor: 8,
    entrance: 'w',
    floors: [
      {
        low: [
          r('storage', 'Зона хранения A'),
          r('storage', 'Зона хранения B'),
          r('storage', 'Зона хранения C'),
        ],
        high: [r('dock', 'Док 1'), r('dock', 'Док 2'), r('dock', 'Док 3')],
      },
    ],
  },
  {
    code: 'WH-3',
    name: 'Холодильный склад',
    type: 'warehouse',
    rect: { x0: 425, y0: 100, x1: 555, y1: 165 },
    floorHeight: 8,
    corridor: 8,
    entrance: 'e',
    floors: [
      {
        low: [
          r('cold_storage', 'Камера 1'),
          r('cold_storage', 'Камера 2'),
          r('cold_storage', 'Камера 3'),
        ],
        high: [r('dock', 'Док 1'), r('dock', 'Док 2')],
      },
    ],
  },
  {
    code: 'PR-1',
    name: 'Цех №1',
    type: 'production',
    rect: { x0: 225, y0: 222, x1: 375, y1: 292 },
    floorHeight: 6,
    corridor: 6,
    entrance: 's',
    floors: [
      {
        low: [
          r('workshop', 'Участок сборки'),
          r('workshop', 'Участок сварки'),
          r('storage', 'Склад комплектующих'),
        ],
        high: [r('workshop', 'Механический участок'), r('workshop', 'Покрасочный участок')],
      },
      {
        low: offices('Мастерская', 'Кабинет мастера'),
        high: [r('workshop', 'Участок контроля'), r('office', 'Бытовка')],
      },
    ],
  },
  {
    code: 'PR-2',
    name: 'Цех №2',
    type: 'production',
    rect: { x0: 225, y0: 308, x1: 375, y1: 365 },
    floorHeight: 6,
    corridor: 6,
    entrance: 'e',
    floors: [
      {
        low: [r('workshop', 'Линия упаковки'), r('workshop', 'Линия розлива')],
        high: [r('workshop', 'Участок фасовки'), r('storage', 'Склад тары')],
      },
      {
        low: [r('office', 'Технологи'), r('workshop', 'Ремонтный участок')],
        high: offices('Бытовка'),
      },
    ],
  },
  {
    code: 'UT-1',
    name: 'Энергоблок',
    type: 'utility',
    rect: { x0: 430, y0: 225, x1: 480, y1: 270 },
    floorHeight: 7,
    corridor: 4,
    entrance: 's',
    floors: [{ low: [r('workshop', 'Котельная')], high: [r('workshop', 'Электрощитовая')] }],
  },
  {
    code: 'GAR-1',
    name: 'Гараж и зарядная станция',
    type: 'utility',
    rect: { x0: 500, y0: 225, x1: 565, y1: 280 },
    floorHeight: 6,
    corridor: 6,
    entrance: 's',
    floors: [
      {
        low: [r('workshop', 'Ремонтный бокс'), r('workshop', 'Зарядная станция')],
        high: [r('storage', 'Склад запчастей')],
      },
    ],
  },
];

const ROOM_CAPACITY: Record<RoomType, number> = {
  storage: 8,
  cold_storage: 4,
  server: 2,
  office: 6,
  workshop: 15,
  corridor: 30,
  dock: 4,
};

const ROOM_ACCESS: Record<RoomType, number> = {
  storage: 1,
  cold_storage: 1,
  server: 2,
  office: 0,
  workshop: 0,
  corridor: 0,
  dock: 1,
};

// ---------------------------------------------------------------- roads

interface Line {
  /** 'h': y fixed, from a to b along x; 'v': x fixed, along y. */
  dir: 'h' | 'v';
  at: number;
  a: number;
  b: number;
  points: Set<number>;
}

const SITE = { name: 'АО «Завод Логистик»', width: 600, height: 400 };

const makeLines = (): Line[] => [
  ...[20, 200, 380].map((y): Line => ({ dir: 'h', at: y, a: 20, b: 580, points: new Set() })),
  ...[20, 200, 400, 580].map((x): Line => ({ dir: 'v', at: x, a: 20, b: 380, points: new Set() })),
];

class RoadBuilder {
  lines = makeLines();
  nodes: RoadNodeDTO[] = [];
  edges: [string, string][] = [];
  private byKey = new Map<string, RoadNodeDTO>();

  node(x: number, y: number, kind: RoadNodeKind = 'junction', ref: string | null = null) {
    const key = `${x.toFixed(2)},${y.toFixed(2)}`;
    const existing = this.byKey.get(key);
    if (existing) {
      if (kind !== 'junction') Object.assign(existing, { kind, ref });
      return existing;
    }
    const n: RoadNodeDTO = { id: `n${this.nodes.length + 1}`, x, y, kind, ref };
    this.nodes.push(n);
    this.byKey.set(key, n);
    return n;
  }

  /** Connect a point to the nearest road line straight in direction `side`. */
  spur(x: number, y: number, side: Side, kind: RoadNodeKind, ref: string | null) {
    const feature = this.node(x, y, kind, ref);
    let best: Line | null = null;
    for (const line of this.lines) {
      if (side === 'n' || side === 's') {
        if (line.dir !== 'h' || x < line.a || x > line.b) continue;
        if (side === 's' ? line.at >= y : line.at <= y) continue;
        if (!best || Math.abs(line.at - y) < Math.abs(best.at - y)) best = line;
      } else {
        if (line.dir !== 'v' || y < line.a || y > line.b) continue;
        if (side === 'w' ? line.at >= x : line.at <= x) continue;
        if (!best || Math.abs(line.at - x) < Math.abs(best.at - x)) best = line;
      }
    }
    if (!best) throw new Error(`no road for spur at ${x},${y}`);
    const along = best.dir === 'h' ? x : y;
    best.points.add(along);
    const joint = best.dir === 'h' ? this.node(x, best.at) : this.node(best.at, y);
    this.edges.push([feature.id, joint.id]);
  }

  finish() {
    for (const h of this.lines.filter((l) => l.dir === 'h')) {
      for (const v of this.lines.filter((l) => l.dir === 'v')) {
        if (v.at >= h.a && v.at <= h.b && h.at >= v.a && h.at <= v.b) {
          h.points.add(v.at);
          v.points.add(h.at);
        }
      }
    }
    for (const line of this.lines) {
      line.points.add(line.a);
      line.points.add(line.b);
      const sorted = [...line.points].sort((p, q) => p - q);
      for (let i = 1; i < sorted.length; i++) {
        const p =
          line.dir === 'h' ? this.node(sorted[i - 1], line.at) : this.node(line.at, sorted[i - 1]);
        const q = line.dir === 'h' ? this.node(sorted[i], line.at) : this.node(line.at, sorted[i]);
        this.edges.push([p.id, q.id]);
      }
    }
  }
}

// ---------------------------------------------------------------- people

const MALE_FIRST = [
  'Иван',
  'Пётр',
  'Алексей',
  'Сергей',
  'Дмитрий',
  'Андрей',
  'Михаил',
  'Николай',
  'Олег',
  'Виктор',
  'Павел',
  'Юрий',
];
const FEMALE_FIRST = [
  'Анна',
  'Мария',
  'Елена',
  'Ольга',
  'Наталья',
  'Ирина',
  'Татьяна',
  'Светлана',
  'Юлия',
  'Екатерина',
];
const SURNAMES = [
  'Иванов',
  'Петров',
  'Смирнов',
  'Кузнецов',
  'Попов',
  'Соколов',
  'Лебедев',
  'Козлов',
  'Новиков',
  'Морозов',
  'Волков',
  'Соловьёв',
  'Васильев',
  'Зайцев',
  'Павлов',
  'Семёнов',
  'Голубев',
  'Виноградов',
  'Богданов',
  'Воробьёв',
];
const PATRONYMIC_ROOTS = [
  'Иван',
  'Петр',
  'Алексе',
  'Сергее',
  'Дмитрие',
  'Андрее',
  'Михайл',
  'Николае',
];

function fullName(rng: Rng): string {
  const female = rng() < 0.4;
  const surname = pick(rng, SURNAMES) + (female ? 'а' : '');
  const first = pick(rng, female ? FEMALE_FIRST : MALE_FIRST);
  const root = pick(rng, PATRONYMIC_ROOTS);
  const base = root.endsWith('е') ? root.slice(0, -1) + 'е' : root + 'о';
  const patronymic = female ? `${base}вна` : `${base}вич`;
  return `${surname} ${first} ${patronymic}`;
}

interface DepartmentSpec {
  name: string;
  count: number;
  positions: string[];
  /** Buildings whose non-corridor rooms are workplaces and allowed for this department. */
  buildings: string[];
}

const DEPARTMENTS: DepartmentSpec[] = [
  {
    name: 'Склад',
    count: 16,
    positions: ['Кладовщик', 'Водитель погрузчика', 'Грузчик', 'Начальник смены склада'],
    buildings: ['WH-1', 'WH-2', 'WH-3'],
  },
  {
    name: 'Производство',
    count: 18,
    positions: ['Оператор линии', 'Слесарь', 'Сварщик', 'Мастер участка'],
    buildings: ['PR-1', 'PR-2', 'UT-1'],
  },
  {
    name: 'Администрация',
    count: 10,
    positions: ['Бухгалтер', 'Менеджер', 'Специалист', 'Экономист'],
    buildings: ['ADM-1'],
  },
  { name: 'ОТК', count: 6, positions: ['Лаборант', 'Инженер ОТК'], buildings: ['LAB-1'] },
  {
    name: 'ИТ',
    count: 3,
    positions: ['Системный администратор', 'Инженер-программист'],
    buildings: ['ADM-1'],
  },
  { name: 'Охрана', count: 5, positions: ['Охранник', 'Начальник охраны'], buildings: ['CP-1'] },
  { name: 'Транспорт', count: 4, positions: ['Водитель', 'Механик'], buildings: ['GAR-1'] },
];

// ---------------------------------------------------------------- vehicles

const PLATE_LETTERS = 'АВЕКМНОРСТУХ';

function plate(rng: Rng): string {
  const l = () => pick(rng, [...PLATE_LETTERS]);
  return `${l()}${randInt(rng, 100, 999)}${l()}${l()} ${pick(rng, ['77', '50', '97', '199'])}`;
}

// ---------------------------------------------------------------- world

export interface FixtureWorld {
  scene: SceneDTO;
  /** Mock-only data the scene DTO does not carry. */
  employeeRooms: Map<number, number[]>;
  readerRoles: Map<number, AccessReaderRole>;
}

function partition(rect: Rect, corridor: number, floor: FloorSpec) {
  const horizontal = rect.x1 - rect.x0 >= rect.y1 - rect.y0;
  const mid = horizontal ? (rect.y0 + rect.y1) / 2 : (rect.x0 + rect.x1) / 2;
  const c0 = mid - corridor / 2;
  const c1 = mid + corridor / 2;
  const corridorRect: Rect = horizontal
    ? { x0: rect.x0, y0: c0, x1: rect.x1, y1: c1 }
    : { x0: c0, y0: rect.y0, x1: c1, y1: rect.y1 };

  const rooms: { spec: RoomSpec; rect: Rect; outer: Side }[] = [];
  const side = (specs: RoomSpec[], low: boolean) => {
    const a = horizontal ? rect.x0 : rect.y0;
    const b = horizontal ? rect.x1 : rect.y1;
    const step = (b - a) / specs.length;
    specs.forEach((spec, i) => {
      const s0 = a + i * step;
      const s1 = s0 + step;
      const room: Rect = horizontal
        ? low
          ? { x0: s0, y0: rect.y0, x1: s1, y1: c0 }
          : { x0: s0, y0: c1, x1: s1, y1: rect.y1 }
        : low
          ? { x0: rect.x0, y0: s0, x1: c0, y1: s1 }
          : { x0: c1, y0: s0, x1: rect.x1, y1: s1 };
      const outer: Side = horizontal ? (low ? 's' : 'n') : low ? 'w' : 'e';
      rooms.push({ spec, rect: room, outer });
    });
  };
  side(floor.low, true);
  side(floor.high, false);
  return { corridorRect, rooms };
}

/** Point just outside the wall on `side` at the wall's middle (or at `along`). */
function wallPoint(rect: Rect, side: Side, offset: number, along?: number): Point {
  const [cx, cy] = rectCenter(rect);
  switch (side) {
    case 's':
      return [along ?? cx, rect.y0 - offset];
    case 'n':
      return [along ?? cx, rect.y1 + offset];
    case 'w':
      return [rect.x0 - offset, along ?? cy];
    case 'e':
      return [rect.x1 + offset, along ?? cy];
  }
}

export function buildFixtureWorld(seed = 42): FixtureWorld {
  const rng = mulberry32(seed);
  const roads = new RoadBuilder();
  const buildings: BuildingDTO[] = [];
  const sensors: SensorDTO[] = [];
  const readerRoles = new Map<number, AccessReaderRole>();
  const roomsByBuilding = new Map<string, RoomDTO[]>();
  let roomId = 0;

  const addSensor = (s: Omit<SensorDTO, 'id' | 'code'>, prefix: string) => {
    const id = sensors.length + 1;
    const sensor: SensorDTO = { ...s, id, code: `S-${prefix}-${String(id).padStart(3, '0')}` };
    sensors.push(sensor);
    const role = s.config.role as AccessReaderRole | undefined;
    if (s.type === 'access_reader' && role) readerRoles.set(id, role);
    return sensor;
  };

  const zones: ZoneDTO[] = [];
  const addZone = (z: Omit<ZoneDTO, 'id'>) => {
    const zone = { ...z, id: zones.length + 1 };
    zones.push(zone);
    return zone;
  };

  addZone({
    code: 'Z-SPEED-SITE',
    name: 'Ограничение скорости по территории',
    type: 'speed_limit',
    polygon: rectPoly({ x0: 0, y0: 0, x1: 600, y1: 400 }),
    floor: 0,
    speed_limit: 20,
    allowed_vehicle_types: [],
  });
  const truckParking = addZone({
    code: 'Z-PARK-TRUCK',
    name: 'Стоянка грузовиков',
    type: 'parking',
    polygon: rectPoly({ x0: 315, y0: 35, x1: 385, y1: 80 }),
    floor: 0,
    speed_limit: 10,
    allowed_vehicle_types: ['truck'],
  });
  const carParking = addZone({
    code: 'Z-PARK-CAR',
    name: 'Парковка легковых',
    type: 'parking',
    polygon: rectPoly({ x0: 205, y0: 35, x1: 262, y1: 80 }),
    floor: 0,
    speed_limit: 10,
    allowed_vehicle_types: ['car', 'electrocar'],
  });
  const loadingZones = new Map<string, ZoneDTO>();
  loadingZones.set(
    'WH-1',
    addZone({
      code: 'Z-LOAD-WH-1',
      name: 'Погрузка WH-1',
      type: 'loading',
      polygon: rectPoly({ x0: 50, y0: 52, x1: 170, y1: 80 }),
      floor: 0,
      speed_limit: 10,
      allowed_vehicle_types: ['truck', 'forklift'],
    }),
  );
  loadingZones.set(
    'WH-2',
    addZone({
      code: 'Z-LOAD-WH-2',
      name: 'Погрузка WH-2',
      type: 'loading',
      polygon: rectPoly({ x0: 225, y0: 170, x1: 375, y1: 192 }),
      floor: 0,
      speed_limit: 10,
      allowed_vehicle_types: ['truck', 'forklift'],
    }),
  );
  loadingZones.set(
    'WH-3',
    addZone({
      code: 'Z-LOAD-WH-3',
      name: 'Погрузка WH-3',
      type: 'loading',
      polygon: rectPoly({ x0: 425, y0: 165, x1: 555, y1: 192 }),
      floor: 0,
      speed_limit: 10,
      allowed_vehicle_types: ['truck', 'forklift'],
    }),
  );
  addZone({
    code: 'Z-DANGER-UT-1',
    name: 'Опасная зона энергоблока',
    type: 'danger',
    polygon: rectPoly({ x0: 420, y0: 212, x1: 490, y1: 285 }),
    floor: 0,
    speed_limit: 5,
    allowed_vehicle_types: [],
  });
  addZone({
    code: 'Z-RESTRICTED-1',
    name: 'Запретная зона за цехами',
    type: 'restricted',
    polygon: rectPoly({ x0: 420, y0: 300, x1: 570, y1: 368 }),
    floor: 0,
    speed_limit: null,
    allowed_vehicle_types: [],
  });

  // Gate, parking and charger road nodes.
  const gate = roads.node(300, 20, 'gate', 'CP-1');
  const outside = roads.node(300, -25, 'gate_outside', null);
  roads.edges.push([outside.id, gate.id]);
  roads.lines[0].points.add(300);
  roads.spur(350, 57, 's', 'parking', 'Z-PARK-TRUCK');
  roads.spur(233, 57, 's', 'parking', 'Z-PARK-CAR');
  roads.spur(512, 214, 's', 'charger', 'GAR-1');

  for (const [bi, spec] of BUILDINGS.entries()) {
    const buildingId = bi + 1;
    const rooms: RoomDTO[] = [];
    let entranceReaderPlaced = false;

    spec.floors.forEach((floorSpec, fi) => {
      const floor = fi + 1;
      const { corridorRect, rooms: parts } = partition(spec.rect, spec.corridor, floorSpec);
      const corridor: RoomDTO = {
        id: ++roomId,
        building_id: buildingId,
        floor,
        code: `${spec.code}-${floor}C`,
        name: spec.type === 'warehouse' ? 'Проезд' : `Коридор ${floor} этажа`,
        type: 'corridor',
        polygon: rectPoly(corridorRect),
        capacity: ROOM_CAPACITY.corridor,
        access_level: 0,
      };
      rooms.push(corridor);
      const cc = rectCenter(corridorRect);
      const corridorLength = Math.max(
        corridorRect.x1 - corridorRect.x0,
        corridorRect.y1 - corridorRect.y0,
      );
      // Point `d` metres from the corridor centre along its long axis.
      const along = (d: number): Point =>
        corridorRect.x1 - corridorRect.x0 >= corridorRect.y1 - corridorRect.y0
          ? [cc[0] + d, cc[1]]
          : [cc[0], cc[1] + d];

      addSensor(
        {
          type: 'smoke',
          name: `Дымовой датчик · ${corridor.name}`,
          building_id: buildingId,
          room_id: corridor.id,
          x: along(2)[0],
          y: along(2)[1],
          floor,
          config: { threshold: 0.3 },
        },
        'SM',
      );
      if (floor === 1) {
        const role: AccessReaderRole =
          spec.type === 'checkpoint' ? 'turnstile' : 'building_entrance';
        addSensor(
          {
            type: 'access_reader',
            name: role === 'turnstile' ? 'Турникет КПП' : `Вход · ${spec.code}`,
            building_id: buildingId,
            room_id: null,
            x: along(-3)[0],
            y: along(-3)[1],
            floor,
            config: { role },
          },
          'AR',
        );
        if (role === 'turnstile') {
          addSensor(
            {
              type: 'access_reader',
              name: `Вход · ${spec.code}`,
              building_id: buildingId,
              room_id: null,
              x: along(3)[0],
              y: along(3)[1],
              floor,
              config: { role: 'building_entrance' },
            },
            'AR',
          );
        }
        entranceReaderPlaced = true;
        const kw = { warehouse: 40, production: 180, office: 30, checkpoint: 5, utility: 120 }[
          spec.type
        ];
        addSensor(
          {
            type: 'energy_meter',
            name: `Электросчётчик · ${spec.code}`,
            building_id: buildingId,
            room_id: corridor.id,
            x: along(-corridorLength * 0.35)[0],
            y: along(-corridorLength * 0.35)[1],
            floor,
            config: { base_kw: kw },
          },
          'EM',
        );
      }

      let dockIdx = 0;
      parts.forEach(({ spec: rs, rect, outer }, i) => {
        const isDock = rs.type === 'dock';
        const room: RoomDTO = {
          id: ++roomId,
          building_id: buildingId,
          floor,
          code: isDock
            ? `${spec.code}-D${++dockIdx}`
            : `${spec.code}-${floor}${String(i + 1).padStart(2, '0')}`,
          name: rs.name,
          type: rs.type,
          polygon: rectPoly(rect),
          capacity: ROOM_CAPACITY[rs.type],
          access_level: rs.name === 'Кабинет директора' ? 2 : ROOM_ACCESS[rs.type],
        };
        rooms.push(room);
        const c = rectCenter(rect);
        // Reader on the corridor side of the room.
        const toCorridor: Point =
          outer === 's'
            ? [c[0], rect.y1 - 1.5]
            : outer === 'n'
              ? [c[0], rect.y0 + 1.5]
              : outer === 'w'
                ? [rect.x1 - 1.5, c[1]]
                : [rect.x0 + 1.5, c[1]];
        addSensor(
          {
            type: 'access_reader',
            name: `Считыватель · ${rs.name}`,
            building_id: buildingId,
            room_id: room.id,
            x: toCorridor[0],
            y: toCorridor[1],
            floor,
            config: { role: 'room' },
          },
          'AR',
        );

        if (rs.type === 'storage' || rs.type === 'cold_storage') {
          addSensor(
            {
              type: 'storage_fill',
              name: `Заполненность · ${rs.name}`,
              building_id: buildingId,
              room_id: room.id,
              x: c[0] - 2,
              y: c[1],
              floor,
              config: { max_percent: 95 },
            },
            'SF',
          );
        }
        const climate =
          rs.type === 'storage'
            ? { min: 5, max: 30, base: 16, hum_min: 30, hum_max: 70 }
            : rs.type === 'cold_storage'
              ? { min: -25, max: -18, base: -21, hum_min: 70, hum_max: 95 }
              : rs.type === 'server'
                ? { min: 18, max: 27, base: 22, hum_min: 30, hum_max: 60 }
                : rs.type === 'office' && i % 2 === 0
                  ? { min: 18, max: 26, base: 22, hum_min: 30, hum_max: 60 }
                  : null;
        if (climate) {
          addSensor(
            {
              type: 'climate',
              name: `Климат · ${rs.name}`,
              building_id: buildingId,
              room_id: room.id,
              x: c[0] + 2,
              y: c[1],
              floor,
              config: climate,
            },
            'CL',
          );
        }
        if (isDock) {
          const door = wallPoint(rect, outer, -1);
          addSensor(
            {
              type: 'dock_gate',
              name: `Ворота · ${spec.code} ${rs.name}`,
              building_id: buildingId,
              room_id: room.id,
              x: door[0],
              y: door[1],
              floor,
              config: {},
            },
            'DG',
          );
          const [dx, dy] = wallPoint(rect, outer, 12);
          roads.spur(dx, dy, outer, 'dock', room.code);
        }
      });
    });

    if (!entranceReaderPlaced) throw new Error(`no entrance reader in ${spec.code}`);
    const [ex, ey] = wallPoint(spec.rect, spec.entrance, 6);
    roads.spur(ex, ey, spec.entrance, 'entrance', spec.code);

    roomsByBuilding.set(spec.code, rooms);
    buildings.push({
      id: buildingId,
      code: spec.code,
      name: spec.name,
      type: spec.type,
      footprint: rectPoly(spec.rect),
      floors: spec.floors.length,
      floor_height: spec.floorHeight,
      color: BUILDING_COLORS[spec.type],
      rooms,
    });
  }

  addSensor(
    {
      type: 'lpr_camera',
      name: 'Камера КПП · въезд',
      building_id: 1,
      room_id: null,
      x: 296,
      y: 26,
      floor: 0,
      config: { direction: 'in' },
    },
    'LPR',
  );
  addSensor(
    {
      type: 'lpr_camera',
      name: 'Камера КПП · выезд',
      building_id: 1,
      room_id: null,
      x: 304,
      y: 26,
      floor: 0,
      config: { direction: 'out' },
    },
    'LPR',
  );
  roads.finish();

  // Vehicles
  const vehicles: VehicleDTO[] = [];
  const addVehicles = (
    type: VehicleType,
    prefix: string,
    n: number,
    names: string[],
    maxSpeed: number,
    energy: 'fuel' | 'battery',
    home: (i: number) => number | null,
  ) => {
    for (let i = 0; i < n; i++) {
      vehicles.push({
        id: vehicles.length + 1,
        code: `${prefix}-${String(i + 1).padStart(2, '0')}`,
        plate: plate(rng),
        type,
        name: names[i % names.length],
        max_speed: maxSpeed,
        energy_type: energy,
        home_zone_id: home(i),
      });
    }
  };
  const whCodes = ['WH-1', 'WH-2', 'WH-3'];
  addVehicles(
    'truck',
    'TR',
    6,
    ['КАМАЗ-65115', 'ГАЗон NEXT', 'MAN TGS'],
    40,
    'fuel',
    () => truckParking.id,
  );
  addVehicles(
    'forklift',
    'FL',
    6,
    ['Погрузчик Toyota 8FBE', 'Погрузчик Jungheinrich EFG'],
    15,
    'battery',
    (i) => loadingZones.get(whCodes[Math.floor(i / 2)])!.id,
  );
  addVehicles('electrocar', 'EC', 4, ['Электрокар ЭК-2'], 25, 'battery', () => null);
  addVehicles('car', 'CAR', 4, ['Lada Largus', 'Haval Jolion'], 40, 'fuel', () => carParking.id);

  // Employees
  const employees: EmployeeBriefDTO[] = [];
  const employeeRooms = new Map<number, number[]>();
  for (const dep of DEPARTMENTS) {
    const allowed = dep.buildings.flatMap((code) =>
      roomsByBuilding
        .get(code)!
        .filter((rm) => rm.type !== 'corridor' && rm.access_level < 2)
        .map((rm) => rm.id),
    );
    for (let i = 0; i < dep.count; i++) {
      const id = employees.length + 1;
      employees.push({
        id,
        full_name: fullName(rng),
        position: i === 0 ? dep.positions[dep.positions.length - 1] : pick(rng, dep.positions),
        department: dep.name,
      });
      employeeRooms.set(id, allowed);
    }
  }

  return {
    scene: {
      site: SITE,
      buildings,
      zones,
      roads: { nodes: roads.nodes, edges: roads.edges },
      sensors,
      vehicles,
      employees,
    },
    employeeRooms,
    readerRoles,
  };
}

let cached: FixtureWorld | null = null;

/** Shared instance: the mock scene and the mock live stream must see the same world. */
export function getFixtureWorld(): FixtureWorld {
  cached ??= buildFixtureWorld();
  return cached;
}
