// Dev-only in-browser simulator producing WS messages per PLAN.md §3.6.
// Deliberately simple: enough motion, events and incidents to build the UI without the backend.
import type { Point, RoadNodeDTO, RoomDTO, SceneDTO, VehicleDTO } from '../api/sceneTypes';
import type {
  AccessEvent,
  CheckpointEvent,
  IncidentDTO,
  IncidentSeverity,
  IncidentStatus,
  IncidentType,
  SensorState,
  SensorStatus,
  SnapshotMessage,
  TickMessage,
  VehicleState,
  WsMessage,
} from '../api/wsTypes';
import { OUTDOOR_KEY } from '../api/wsTypes';
import { getFixtureWorld } from './fixtureScene';
import { mulberry32, pick, type Rng } from './random';

const TICK_MS = 1000;
const HISTORY_KEEP_MS = 90 * 60_000;
const KEYFRAME_EVERY_MS = 60_000;
/** Simulated time before going live, so history exists right away. */
const PREROLL_MS = 30 * 60_000;

// ---------------------------------------------------------------- helpers

const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(bx - ax, by - ay);
const between = (rng: Rng, a: number, b: number) => a + rng() * (b - a);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number, digits = 1) => {
  const k = 10 ** digits;
  return Math.round(v * k) / k;
};

function simStart(): number {
  const d = new Date();
  d.setHours(7, 45, 0, 0);
  return d.getTime() - PREROLL_MS;
}

function readSpeed(): number {
  try {
    const v = Number(new URLSearchParams(location.search).get('speed'));
    return Number.isFinite(v) && v > 0 ? Math.min(v, 120) : 1;
  } catch {
    return 1;
  }
}

// ---------------------------------------------------------------- agents

interface VehicleAgent {
  dto: VehicleDTO;
  state: VehicleState;
  cruise: number;
  /** Road mode: node we are heading to, and the one we came from. */
  target: RoadNodeDTO | null;
  /** Last node reached, and the one before it (to avoid U-turns). */
  prev: RoadNodeDTO | null;
  cameFrom: RoadNodeDTO | null;
  waitUntil: number;
  waitStatus: VehicleState['status'];
  /** Indoor mode (forklifts): back and forth along a warehouse aisle. */
  aisle: { a: Point; b: Point; towardB: boolean } | null;
  speedingUntil: number;
  dockRoomCode: string | null;
  outside: boolean;
}

type PersonLoc = null | string; // null = off site, OUTDOOR_KEY or String(room_id)

interface PersonAgent {
  id: number;
  rooms: number[];
  workplace: number;
  loc: PersonLoc;
  target: number | null;
  nextAt: number;
}

interface Fault {
  sensorId: number;
  kind: 'spike' | 'offline' | 'overflow';
  until: number;
}

type Listener = (msg: WsMessage) => void;

export interface Keyframe {
  ts: number;
  snapshot: SnapshotMessage;
}

export interface LogEntry {
  ts: number;
  msg: WsMessage;
}

// ---------------------------------------------------------------- engine

export class MockEngine {
  readonly speed = readSpeed();
  now = simStart();
  private rng = mulberry32(7);
  private scene: SceneDTO;
  private nodes = new Map<string, RoadNodeDTO>();
  private adj = new Map<string, RoadNodeDTO[]>();
  private vehicles: VehicleAgent[] = [];
  private people: PersonAgent[] = [];
  private sensors = new Map<number, SensorState>();
  private faults = new Map<number, Fault>();
  private incidents = new Map<string, IncidentDTO>();
  private nextIncidentId = 1;
  private listeners = new Set<Listener>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private totalKwh = new Map<number, number>();

  // Lookups
  private roomsById = new Map<number, RoomDTO>();
  private turnstileId = 0;
  private entranceReader = new Map<number, number>();
  private roomReader = new Map<number, number>();
  private corridorOf = new Map<string, number>();
  private dockGateByRoomCode = new Map<string, number>();
  private warehouseBySensor = new Map<number, string>();

  /** Recorded messages (oldest first) and periodic full snapshots, for history. */
  readonly log: LogEntry[] = [];
  readonly keyframes: Keyframe[] = [];

  constructor() {
    const world = getFixtureWorld();
    this.scene = world.scene;
    for (const n of this.scene.roads.nodes) this.nodes.set(n.id, n);
    for (const [a, b] of this.scene.roads.edges) {
      const na = this.nodes.get(a)!;
      const nb = this.nodes.get(b)!;
      this.adj.set(a, [...(this.adj.get(a) ?? []), nb]);
      this.adj.set(b, [...(this.adj.get(b) ?? []), na]);
    }
    for (const b of this.scene.buildings) {
      for (const r of b.rooms) {
        this.roomsById.set(r.id, r);
        if (r.type === 'corridor') this.corridorOf.set(`${b.id}:${r.floor}`, r.id);
      }
    }
    for (const s of this.scene.sensors) {
      const role = s.config.role;
      if (s.type === 'access_reader') {
        if (role === 'turnstile') this.turnstileId = s.id;
        else if (role === 'building_entrance') this.entranceReader.set(s.building_id!, s.id);
        else if (role === 'room' && s.room_id !== null) this.roomReader.set(s.room_id, s.id);
      }
      if (s.type === 'dock_gate' && s.room_id !== null) {
        this.dockGateByRoomCode.set(this.roomsById.get(s.room_id)!.code, s.id);
      }
      if (s.building_id !== null) {
        const b = this.scene.buildings.find((bb) => bb.id === s.building_id)!;
        if (b.type === 'warehouse') this.warehouseBySensor.set(s.id, b.code);
      }
      this.sensors.set(s.id, this.initialSensor(s.id));
    }
    this.initVehicles();
    this.initPeople(world.employeeRooms);

    // Pre-roll: simulate the last half hour so history and presence are populated.
    const liveAt = this.now + PREROLL_MS;
    while (this.now < liveAt) this.step();
  }

  // ------------------------------------------------------------ public API

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    if (!this.timer) this.timer = setInterval(() => this.step(), TICK_MS);
    return () => this.listeners.delete(listener);
  }

  snapshot(): SnapshotMessage {
    return {
      type: 'snapshot',
      ts: this.now,
      vehicles: this.vehicles.map((v) => ({ ...v.state })),
      sensors: [...this.sensors.values()].map((s) => ({ ...s, payload: { ...s.payload } })),
      presence: this.presenceMap(),
      incidents: [...this.incidents.values()].map((i) => ({ ...i })),
    };
  }

  // ------------------------------------------------------------ setup

  private initialSensor(id: number): SensorState {
    const s = this.scene.sensors.find((x) => x.id === id)!;
    const cfg = s.config as Record<string, number>;
    switch (s.type) {
      case 'climate':
        return {
          id,
          value: round(cfg.base + between(this.rng, -1, 1)),
          payload: { humidity: round((cfg.hum_min + cfg.hum_max) / 2) },
          status: 'ok',
        };
      case 'storage_fill':
        return { id, value: round(between(this.rng, 35, 80)), payload: {}, status: 'ok' };
      case 'smoke':
        return { id, value: 0.01, payload: { fire: false }, status: 'ok' };
      case 'dock_gate':
        return { id, value: 0, payload: { occupied_by_vehicle_id: null }, status: 'ok' };
      case 'energy_meter':
        this.totalKwh.set(id, between(this.rng, 1000, 5000));
        return { id, value: cfg.base_kw, payload: { total_kwh: 0 }, status: 'ok' };
      default:
        return { id, value: null, payload: {}, status: 'ok' };
    }
  }

  private initVehicles() {
    const parkingNode = (ref: string) => this.scene.roads.nodes.find((n) => n.ref === ref)!;
    const junctions = this.scene.roads.nodes.filter((n) => n.kind === 'junction');
    const warehouses = this.scene.buildings.filter((b) => b.type === 'warehouse');
    let forklifts = 0;
    for (const dto of this.scene.vehicles) {
      const agent: VehicleAgent = {
        dto,
        state: {
          id: dto.id,
          x: 0,
          y: 0,
          floor: 0,
          heading: 0,
          speed: 0,
          energy_level: Math.round(between(this.rng, 40, 100)),
          status: 'idle',
        },
        cruise:
          { truck: 17, forklift: 7, electrocar: 15, car: 18 }[dto.type] + between(this.rng, -2, 2),
        target: null,
        prev: null,
        cameFrom: null,
        waitUntil: this.now + between(this.rng, 0, 60_000),
        waitStatus: 'idle',
        aisle: null,
        speedingUntil: 0,
        dockRoomCode: null,
        outside: false,
      };
      if (dto.type === 'forklift') {
        // Two per warehouse, along the aisle (corridor) of WH-1..3.
        const wh = warehouses[Math.floor(forklifts++ / 2) % warehouses.length];
        const corr = wh.rooms.find((r) => r.type === 'corridor')!.polygon;
        const [x0, y0] = corr[0];
        const [x1, y1] = corr[2];
        const horizontal = x1 - x0 >= y1 - y0;
        const cy = (y0 + y1) / 2;
        const cx = (x0 + x1) / 2;
        const a: Point = horizontal ? [x0 + 4, cy] : [cx, y0 + 4];
        const b: Point = horizontal ? [x1 - 4, cy] : [cx, y1 - 4];
        agent.aisle = { a, b, towardB: this.rng() < 0.5 };
        const t = this.rng();
        agent.state.x = a[0] + (b[0] - a[0]) * t;
        agent.state.y = a[1] + (b[1] - a[1]) * t;
        agent.state.floor = 1;
      } else {
        const start =
          dto.type === 'truck'
            ? parkingNode('Z-PARK-TRUCK')
            : dto.type === 'car'
              ? parkingNode('Z-PARK-CAR')
              : pick(this.rng, junctions);
        agent.state.x = start.x + between(this.rng, -6, 6) * (start.kind === 'parking' ? 1 : 0);
        agent.state.y = start.y + between(this.rng, -6, 6) * (start.kind === 'parking' ? 1 : 0);
        agent.prev = start;
        agent.target = start;
      }
      this.vehicles.push(agent);
    }
  }

  private initPeople(employeeRooms: Map<number, number[]>) {
    for (const e of this.scene.employees) {
      const rooms = employeeRooms.get(e.id) ?? [];
      const security = e.department === 'Охрана';
      const p: PersonAgent = {
        id: e.id,
        rooms,
        workplace: rooms[e.id % Math.max(rooms.length, 1)],
        loc: null,
        target: null,
        // Security is already on shift; everyone else arrives 07:20–08:25.
        nextAt: security ? this.now : this.now + between(this.rng, 5 * 60_000, 70 * 60_000),
      };
      if (security && p.workplace !== undefined) {
        p.loc = String(p.workplace);
        p.nextAt = this.now + between(this.rng, 10 * 60_000, 40 * 60_000);
      }
      this.people.push(p);
    }
  }

  // ------------------------------------------------------------ loop

  private step() {
    const dtMs = TICK_MS * this.speed;
    this.now += dtMs;
    const out: WsMessage[] = [];
    const changed = new Set<number>();

    for (const v of this.vehicles) this.moveVehicle(v, dtMs / 1000, out, changed);
    for (const p of this.people) if (this.now >= p.nextAt) this.actPerson(p, out);
    this.updateSensors(dtMs / 1000, changed, out);
    this.maybeFault(dtMs, out);
    this.expireIncidents(out);

    const tick: TickMessage = {
      type: 'tick',
      ts: this.now,
      vehicles: this.vehicles.map((v) => ({ ...v.state })),
      sensors: [...changed].map((id) => {
        const s = this.sensors.get(id)!;
        return { ...s, payload: { ...s.payload } };
      }),
    };
    out.push(tick);
    for (const msg of out) this.emit(msg);
    if (
      this.keyframes.length === 0 ||
      this.now - this.keyframes[this.keyframes.length - 1].ts >= KEYFRAME_EVERY_MS
    ) {
      this.keyframes.push({ ts: this.now, snapshot: this.snapshot() });
    }
    this.trimHistory();
  }

  private emit(msg: WsMessage) {
    this.log.push({ ts: this.now, msg });
    for (const l of this.listeners) l(msg);
  }

  private trimHistory() {
    const cutoff = this.now - HISTORY_KEEP_MS;
    while (this.keyframes.length > 1 && this.keyframes[1].ts < cutoff) this.keyframes.shift();
    const keepFrom = this.keyframes[0]?.ts ?? cutoff;
    let drop = 0;
    while (drop < this.log.length && this.log[drop].ts < keepFrom) drop++;
    if (drop > 0) this.log.splice(0, drop);
  }

  // ------------------------------------------------------------ vehicles

  private moveVehicle(v: VehicleAgent, dt: number, out: WsMessage[], changed: Set<number>) {
    const s = v.state;
    if (this.now < v.waitUntil) {
      s.speed = 0;
      s.status = v.waitStatus;
      if (
        v.waitStatus === 'loading' ||
        (v.dto.type === 'electrocar' && v.prev?.kind === 'charger')
      ) {
        s.energy_level = Math.min(
          100,
          s.energy_level + (v.dto.energy_type === 'battery' ? 0.2 * dt : 0),
        );
      }
      return;
    }
    if (v.dockRoomCode) {
      this.setDockGate(v.dockRoomCode, null, changed);
      v.dockRoomCode = null;
    }

    let speed = v.cruise + between(this.rng, -1, 1);
    if (this.now < v.speedingUntil) speed = v.dto.max_speed * 0.8;
    else if (v.dto.type !== 'forklift' && this.rng() < 0.0015 * dt) {
      v.speedingUntil = this.now + 40_000;
    }
    let remaining = (speed / 3.6) * dt;

    if (v.aisle) {
      const { a, b } = v.aisle;
      while (remaining > 0) {
        const [tx, ty] = v.aisle.towardB ? b : a;
        const d = dist(s.x, s.y, tx, ty);
        s.heading = Math.atan2(ty - s.y, tx - s.x);
        if (d > remaining) {
          s.x += ((tx - s.x) / d) * remaining;
          s.y += ((ty - s.y) / d) * remaining;
          remaining = 0;
        } else {
          s.x = tx;
          s.y = ty;
          remaining -= d;
          v.aisle.towardB = !v.aisle.towardB;
        }
        if (this.rng() < 0.02 * dt) {
          this.wait(v, between(this.rng, 8_000, 25_000), 'loading');
          remaining = 0;
        }
      }
      s.speed = round(speed);
      s.status = 'moving';
      s.energy_level = Math.max(5, s.energy_level - 0.01 * dt);
      return;
    }

    while (remaining > 0 && this.now >= v.waitUntil) {
      if (!v.target) v.target = this.chooseNext(v);
      const t = v.target;
      const d = dist(s.x, s.y, t.x, t.y);
      if (d > 1e-6) s.heading = Math.atan2(t.y - s.y, t.x - s.x);
      if (d > remaining) {
        s.x += ((t.x - s.x) / d) * remaining;
        s.y += ((t.y - s.y) / d) * remaining;
        remaining = 0;
      } else {
        s.x = t.x;
        s.y = t.y;
        remaining -= d;
        this.arrive(v, t, out, changed);
      }
    }
    if (this.now >= v.waitUntil) {
      s.speed = round(speed);
      s.status = 'moving';
      s.energy_level = Math.max(
        5,
        s.energy_level - (v.dto.energy_type === 'battery' ? 0.02 : 0.006) * dt,
      );
      if (s.speed > 30) {
        this.openIncident(
          'speeding',
          'warning',
          `vehicle:${v.dto.id}`,
          {
            vehicle_id: v.dto.id,
            x: s.x,
            y: s.y,
            floor: 0,
          },
          `Превышение скорости: ${v.dto.code} (${Math.round(s.speed)} км/ч)`,
          { speed: s.speed, limit: 20 },
          out,
          60_000,
        );
      }
    }
  }

  private wait(v: VehicleAgent, ms: number, status: VehicleState['status']) {
    v.waitUntil = this.now + ms;
    v.waitStatus = status;
    v.state.speed = 0;
    v.state.status = status;
  }

  private arrive(v: VehicleAgent, node: RoadNodeDTO, out: WsMessage[], changed: Set<number>) {
    const from = v.prev;
    v.cameFrom = from;
    v.prev = node;
    v.target = null;
    const type = v.dto.type;

    if (
      from &&
      ((from.kind === 'gate' && node.kind === 'gate_outside') ||
        (from.kind === 'gate_outside' && node.kind === 'gate'))
    ) {
      this.checkpointEvent(v, node.kind === 'gate_outside' ? 'out' : 'in', out);
    }
    switch (node.kind) {
      case 'dock':
        if (type === 'truck' && node.ref) {
          v.dockRoomCode = node.ref;
          this.setDockGate(node.ref, v.dto.id, changed);
          this.wait(v, between(this.rng, 40_000, 120_000), 'loading');
        }
        break;
      case 'parking':
        this.wait(
          v,
          between(this.rng, type === 'car' ? 120_000 : 20_000, type === 'car' ? 600_000 : 90_000),
          'idle',
        );
        if (v.dto.energy_type === 'fuel' && v.state.energy_level < 30) v.state.energy_level = 100;
        break;
      case 'charger':
        this.wait(v, between(this.rng, 30_000, 90_000), 'idle');
        break;
      case 'gate_outside':
        this.wait(v, between(this.rng, 30_000, 120_000), 'idle');
        break;
      case 'entrance':
        if (type === 'electrocar') this.wait(v, between(this.rng, 10_000, 30_000), 'idle');
        break;
    }
  }

  private chooseNext(v: VehicleAgent): RoadNodeDTO {
    const here = v.prev!;
    const all = this.adj.get(here.id) ?? [];
    const type = v.dto.type;
    const allowed = all.filter((n) => {
      if (n.kind === 'dock') return type === 'truck';
      if (n.kind === 'gate_outside') return type === 'truck' || type === 'car';
      if (n.kind === 'parking')
        return (
          (n.ref === 'Z-PARK-TRUCK' && type === 'truck') ||
          (n.ref === 'Z-PARK-CAR' && type === 'car')
        );
      if (n.kind === 'charger') return type === 'electrocar';
      return true;
    });
    const options = allowed.length ? allowed : all;
    const forward = options.filter((n) => n.id !== v.cameFrom?.id && n.id !== here.id);
    const pool = forward.length ? forward : options;
    // Weight special destinations so trucks reach docks regularly.
    const weighted: RoadNodeDTO[] = [];
    for (const n of pool) {
      const w =
        n.kind === 'dock' ? 3 : n.kind === 'gate_outside' ? 1 : n.kind === 'junction' ? 2 : 1;
      for (let i = 0; i < w; i++) weighted.push(n);
    }
    return pick(this.rng, weighted);
  }

  private setDockGate(roomCode: string, vehicleId: number | null, changed: Set<number>) {
    const id = this.dockGateByRoomCode.get(roomCode);
    if (id === undefined) return;
    const s = this.sensors.get(id)!;
    s.value = vehicleId === null ? 0 : 1;
    s.payload = { occupied_by_vehicle_id: vehicleId };
    changed.add(id);
  }

  private checkpointEvent(v: VehicleAgent, direction: 'in' | 'out', out: WsMessage[]) {
    const lpr = this.scene.sensors.filter((s) => s.type === 'lpr_camera');
    const sensor = lpr.find((s) => s.config.direction === direction) ?? lpr[0];
    const unknown = direction === 'in' && v.dto.type === 'truck' && this.rng() < 0.12;
    const plate = unknown ? `Х${Math.floor(between(this.rng, 100, 999))}ХХ 99` : v.dto.plate;
    const event: CheckpointEvent = {
      ts: this.now,
      sensor_id: sensor.id,
      plate,
      vehicle_id: unknown ? null : v.dto.id,
      direction,
      recognized: true,
      allowed: !unknown,
    };
    out.push({ type: 'checkpoint', event });
    if (unknown) {
      this.openIncident(
        'unknown_vehicle',
        'warning',
        `plate:${plate}`,
        {
          sensor_id: sensor.id,
          building_id: sensor.building_id,
          x: sensor.x,
          y: sensor.y,
          floor: 0,
        },
        `Неизвестный автомобиль на КПП: ${plate}`,
        { plate },
        out,
        180_000,
      );
    }
  }

  // ------------------------------------------------------------ people

  private presenceMap(): Record<string, number[]> {
    const map: Record<string, number[]> = { [OUTDOOR_KEY]: [] };
    for (const p of this.people) {
      if (p.loc === null) continue;
      (map[p.loc] ??= []).push(p.id);
    }
    for (const ids of Object.values(map)) ids.sort((a, b) => a - b);
    return map;
  }

  private access(
    p: PersonAgent,
    sensorId: number,
    room: RoomDTO | null,
    buildingId: number,
    direction: 'in' | 'out',
    granted: boolean,
    out: WsMessage[],
  ) {
    const event: AccessEvent = {
      ts: this.now,
      employee_id: p.id,
      card_id: `C${String(p.id).padStart(4, '0')}`,
      sensor_id: sensorId,
      room_id: room?.id ?? null,
      building_id: buildingId,
      direction,
      granted,
    };
    out.push({ type: 'access', event });
  }

  private actPerson(p: PersonAgent, out: WsMessage[]) {
    const dwell = (lo: number, hi: number) => (p.nextAt = this.now + between(this.rng, lo, hi));
    const roomOf = (key: string) => this.roomsById.get(Number(key));

    if (p.loc === null) {
      this.access(p, this.turnstileId, null, 1, 'in', true, out);
      p.loc = OUTDOOR_KEY;
      dwell(30_000, 120_000);
      return;
    }
    if (p.loc === OUTDOOR_KEY) {
      const targetId = this.rng() < 0.7 ? p.workplace : pick(this.rng, p.rooms);
      const target = this.roomsById.get(targetId);
      if (!target) return dwell(60_000, 120_000);
      const reader = this.entranceReader.get(target.building_id)!;
      this.access(p, reader, null, target.building_id, 'in', true, out);
      p.loc = String(this.corridorOf.get(`${target.building_id}:1`));
      p.target = target.id;
      dwell(15_000, 45_000);
      return;
    }
    const here = roomOf(p.loc)!;
    if (here.type === 'corridor') {
      if (p.target !== null && this.roomsById.get(p.target)?.building_id === here.building_id) {
        // Occasionally try a room outside the access group.
        const intruding = this.rng() < 0.04;
        const candidates = intruding
          ? [...this.roomsById.values()].filter(
              (r) =>
                r.building_id === here.building_id &&
                r.type !== 'corridor' &&
                !p.rooms.includes(r.id),
            )
          : [];
        const room = candidates.length ? pick(this.rng, candidates) : this.roomsById.get(p.target)!;
        const granted = !candidates.length;
        this.access(p, this.roomReader.get(room.id)!, room, room.building_id, 'in', granted, out);
        if (granted) {
          p.loc = String(room.id);
          p.target = null;
          dwell(4 * 60_000, 20 * 60_000);
        } else {
          const name = this.scene.employees.find((e) => e.id === p.id)?.full_name ?? '';
          this.openIncident(
            'unauthorized_access',
            'warning',
            `employee:${p.id}`,
            {
              employee_id: p.id,
              room_id: room.id,
              building_id: room.building_id,
              sensor_id: this.roomReader.get(room.id)!,
              ...this.roomPoint(room),
            },
            `Попытка доступа без прав: ${room.name}`,
            { employee: name, room: room.name },
            out,
            5 * 60_000,
          );
          dwell(10_000, 30_000);
        }
        return;
      }
      this.access(
        p,
        this.entranceReader.get(here.building_id)!,
        null,
        here.building_id,
        'out',
        true,
        out,
      );
      p.loc = OUTDOOR_KEY;
      p.target = null;
      dwell(30_000, 180_000);
      return;
    }
    // In a room: leave to the corridor, then another room here or another building.
    this.access(p, this.roomReader.get(here.id)!, here, here.building_id, 'out', true, out);
    p.loc = String(this.corridorOf.get(`${here.building_id}:${here.floor}`));
    const sameBuilding = p.rooms.filter(
      (r) => this.roomsById.get(r)?.building_id === here.building_id && r !== here.id,
    );
    p.target = sameBuilding.length && this.rng() < 0.7 ? pick(this.rng, sameBuilding) : null;
    dwell(10_000, 40_000);
  }

  private roomPoint(room: RoomDTO) {
    const xs = room.polygon.map((pt) => pt[0]);
    const ys = room.polygon.map((pt) => pt[1]);
    return {
      x: (Math.min(...xs) + Math.max(...xs)) / 2,
      y: (Math.min(...ys) + Math.max(...ys)) / 2,
      floor: room.floor,
    };
  }

  // ------------------------------------------------------------ sensors

  private updateSensors(dt: number, changed: Set<number>, out: WsMessage[]) {
    const hour = new Date(this.now).getHours() + new Date(this.now).getMinutes() / 60;
    const work = clamp(Math.sin(((hour - 6) / 14) * Math.PI), 0.25, 1);
    for (const dto of this.scene.sensors) {
      const s = this.sensors.get(dto.id)!;
      const fault = this.faults.get(dto.id);
      if (fault?.kind === 'offline') continue;
      if (this.rng() > 0.35 && !fault) continue;
      const cfg = dto.config as Record<string, number>;
      let next: SensorStatus = s.status;
      switch (dto.type) {
        case 'climate': {
          const daily = 1.2 * Math.sin(((hour - 9) / 24) * 2 * Math.PI);
          let value = cfg.base + daily + between(this.rng, -0.3, 0.3);
          if (fault?.kind === 'spike') value = cfg.max + 3 + between(this.rng, 0, 2);
          s.value = round(value);
          s.payload = {
            humidity: round(
              clamp(
                ((s.payload.humidity as number) ?? 50) + between(this.rng, -0.5, 0.5),
                cfg.hum_min + 2,
                cfg.hum_max - 2,
              ),
            ),
          };
          next =
            value < cfg.min || value > cfg.max
              ? 'alarm'
              : value < cfg.min + 1 || value > cfg.max - 1
                ? 'warning'
                : 'ok';
          break;
        }
        case 'storage_fill': {
          let value = clamp((s.value ?? 50) + between(this.rng, -0.4, 0.45), 15, 92);
          if (fault?.kind === 'overflow') value = 96 + between(this.rng, 0, 3);
          s.value = round(value);
          next = value > (cfg.max_percent ?? 95) ? 'alarm' : value > 85 ? 'warning' : 'ok';
          break;
        }
        case 'smoke':
          s.value = round(between(this.rng, 0.005, 0.03), 3);
          next = 'ok';
          break;
        case 'energy_meter': {
          const kw = cfg.base_kw * (0.4 + 0.6 * work) * (1 + between(this.rng, -0.05, 0.05));
          const total = (this.totalKwh.get(dto.id) ?? 0) + (kw * dt) / 3600;
          this.totalKwh.set(dto.id, total);
          s.value = round(kw);
          s.payload = { total_kwh: round(total) };
          next = 'ok';
          break;
        }
        default:
          continue;
      }
      if (next !== s.status) this.sensorStatusChanged(dto.id, next, out);
      s.status = next;
      changed.add(dto.id);
    }
  }

  private maybeFault(dtMs: number, out: WsMessage[]) {
    for (const [id, f] of this.faults) {
      if (this.now < f.until) continue;
      this.faults.delete(id);
      if (f.kind === 'offline') {
        const s = this.sensors.get(id)!;
        s.status = 'ok';
        this.resolveIncident(`sensor_offline:sensor:${id}`, out);
      }
    }
    // About one fault per ~2 sim minutes.
    if (this.rng() > dtMs / 120_000) return;
    const analog = this.scene.sensors.filter(
      (s) =>
        ['climate', 'storage_fill', 'smoke', 'energy_meter', 'dock_gate'].includes(s.type) &&
        !this.faults.has(s.id),
    );
    const dto = pick(this.rng, analog);
    const kind: Fault['kind'] =
      dto.type === 'climate' && this.rng() < 0.6
        ? 'spike'
        : dto.type === 'storage_fill' && this.rng() < 0.6
          ? 'overflow'
          : 'offline';
    this.faults.set(dto.id, {
      sensorId: dto.id,
      kind,
      until: this.now + between(this.rng, 60_000, 180_000),
    });
    if (kind === 'offline') {
      const s = this.sensors.get(dto.id)!;
      s.status = 'offline';
      this.openIncident(
        'sensor_offline',
        'warning',
        `sensor:${dto.id}`,
        {
          sensor_id: dto.id,
          building_id: dto.building_id,
          room_id: dto.room_id,
          x: dto.x,
          y: dto.y,
          floor: dto.floor,
        },
        `Датчик не отвечает: ${dto.name}`,
        { code: dto.code },
        out,
        null,
      );
    }
  }

  private sensorStatusChanged(id: number, status: SensorStatus, out: WsMessage[]) {
    const dto = this.scene.sensors.find((s) => s.id === id)!;
    const type: IncidentType | null =
      dto.type === 'climate'
        ? 'temperature_out_of_range'
        : dto.type === 'storage_fill'
          ? 'storage_overflow'
          : null;
    if (!type) return;
    const key = `${type}:sensor:${id}`;
    if (status === 'alarm') {
      const s = this.sensors.get(id)!;
      const title =
        type === 'temperature_out_of_range'
          ? `Температура вне диапазона: ${dto.name.replace('Климат · ', '')}`
          : `Склад переполнен: ${dto.name.replace('Заполненность · ', '')}`;
      this.openIncident(
        type,
        type === 'storage_overflow' ? 'warning' : 'critical',
        `sensor:${id}`,
        {
          sensor_id: id,
          building_id: dto.building_id,
          room_id: dto.room_id,
          x: dto.x,
          y: dto.y,
          floor: dto.floor,
        },
        title,
        { value: s.value },
        out,
        null,
      );
    } else if (status === 'ok') {
      this.resolveIncident(key, out);
    }
  }

  // ------------------------------------------------------------ incidents

  private autoResolve = new Map<string, number>();
  private lastUpdate = new Map<string, number>();

  private openIncident(
    type: IncidentType,
    severity: IncidentSeverity,
    object: string,
    place: Partial<
      Pick<
        IncidentDTO,
        'building_id' | 'room_id' | 'x' | 'y' | 'floor' | 'vehicle_id' | 'employee_id' | 'sensor_id'
      >
    >,
    title: string,
    details: Record<string, unknown>,
    out: WsMessage[],
    resolveAfterMs: number | null,
  ) {
    const key = `${type}:${object}`;
    const existing = this.incidents.get(key);
    if (existing) {
      // Repeated triggers: refresh at most every 15 s of sim time.
      if (this.now - (this.lastUpdate.get(key) ?? 0) < 15_000) {
        if (resolveAfterMs !== null) this.autoResolve.set(key, this.now + resolveAfterMs);
        return;
      }
      this.lastUpdate.set(key, this.now);
      existing.details = {
        ...existing.details,
        ...details,
        repeats: ((existing.details.repeats as number) ?? 1) + 1,
      };
      out.push({ type: 'incident', action: 'updated', incident: { ...existing } });
    } else {
      const inc: IncidentDTO = {
        id: this.nextIncidentId++,
        type,
        severity,
        status: 'new',
        started_at: this.now,
        acknowledged_at: null,
        resolved_at: null,
        dedup_key: key,
        building_id: null,
        room_id: null,
        x: null,
        y: null,
        floor: null,
        vehicle_id: null,
        employee_id: null,
        sensor_id: null,
        ...place,
        title,
        details,
        assignee_user_id: null,
        comments: [],
      };
      this.incidents.set(key, inc);
      out.push({ type: 'incident', action: 'created', incident: { ...inc } });
    }
    if (resolveAfterMs !== null) this.autoResolve.set(key, this.now + resolveAfterMs);
  }

  private resolveIncident(key: string, out: WsMessage[]) {
    const inc = this.incidents.get(key);
    if (!inc) return;
    this.incidents.delete(key);
    this.autoResolve.delete(key);
    out.push({
      type: 'incident',
      action: 'updated',
      incident: { ...inc, status: 'resolved', resolved_at: this.now },
    });
  }

  /** Stand-in for PATCH /api/incidents/{id} (feed buttons in mock mode). */
  patchIncident(
    id: number,
    body: { status?: IncidentStatus; assignee_user_id?: number | null },
  ): IncidentDTO {
    const entry = [...this.incidents].find(([, inc]) => inc.id === id);
    if (!entry) throw new Error('Инцидент не найден');
    const [key, inc] = entry;
    if (body.assignee_user_id !== undefined) inc.assignee_user_id = body.assignee_user_id;
    if (body.status === 'acknowledged' && inc.status === 'new') {
      inc.status = 'acknowledged';
      inc.acknowledged_at = this.now;
    }
    if (body.status === 'resolved') {
      inc.status = 'resolved';
      inc.resolved_at = this.now;
      this.incidents.delete(key);
      this.autoResolve.delete(key);
    }
    const result = { ...inc };
    this.emit({ type: 'incident', action: 'updated', incident: result });
    return result;
  }

  /** Stand-in for POST /api/incidents/{id}/comments. */
  commentIncident(id: number, text: string): IncidentDTO {
    const inc = [...this.incidents.values()].find((i) => i.id === id);
    if (!inc) throw new Error('Инцидент закрыт или не найден');
    inc.comments = [
      ...inc.comments,
      { user_id: 0, user_name: 'Администратор (мок)', ts: this.now, text },
    ];
    const result = { ...inc };
    this.emit({ type: 'incident', action: 'updated', incident: result });
    return result;
  }

  private expireIncidents(out: WsMessage[]) {
    for (const [key, at] of this.autoResolve) if (this.now >= at) this.resolveIncident(key, out);
  }
}

let engine: MockEngine | null = null;

export function getMockEngine(): MockEngine {
  engine ??= new MockEngine();
  return engine;
}
