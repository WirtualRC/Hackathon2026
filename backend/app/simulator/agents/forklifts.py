"""Forklifts: work inside their warehouse (floor 1) between storage rooms and docks.

The warehouse is open plan, so they drive straight; footprints are convex, so a
straight line between two points inside never leaves the building.
"""

import math
from datetime import datetime
from enum import StrEnum

import shapely

from app.models.enums import BuildingType, VehicleStatus
from app.simulator.agents.base import Emit, SimContext
from app.simulator.agents.motion import PathFollower
from app.simulator.geometry import Point, random_point_in
from app.simulator.world import BuildingW, VehicleW

CRUISE_KMH = (6.0, 10.0)
STOP_S = (10.0, 40.0)
DOCK_SHARE = 0.7  # of the trips while a truck stands at a dock
DRAIN = 0.05  # %/s while moving
CHARGE_RATE = 0.5  # %/s
LOW_BATTERY = 25.0
CHARGED = 95.0
MARGIN = 2.0  # m from room walls for targets
FLOOR = 1


class Phase(StrEnum):
    IDLE = "idle"
    DRIVING = "driving"
    CHARGING = "charging"
    FORCED = "forced"  # driven by a demo scenario (B-15)


def home_warehouse(ctx: SimContext, vehicle: VehicleW) -> BuildingW | None:
    """The warehouse next to the forklift's home (loading) zone."""
    warehouses = [b for b in ctx.world.buildings.values() if b.type == BuildingType.WAREHOUSE]
    zone = ctx.world.zones.get(vehicle.home_zone_id or 0)
    if not warehouses:
        return None
    if zone is None:
        return warehouses[vehicle.id % len(warehouses)]
    return min(warehouses, key=lambda b: b.footprint.distance(zone.polygon))


class ForkliftAgent:
    def __init__(self, ctx: SimContext, vehicle: VehicleW, warehouse: BuildingW) -> None:
        self.ctx = ctx
        self.vehicle = vehicle
        self.warehouse = warehouse
        self.rng = ctx.child_rng()
        self.cruise = self.rng.uniform(*CRUISE_KMH)
        self.charger = self._charger_spot()
        self.follower: PathFollower | None = None
        self.phase = Phase.IDLE
        self.charging_trip = False  # the current drive goes to the charger
        self.wait = self.rng.uniform(0, 30)
        self.floor = FLOOR
        self.heading = self.rng.uniform(-math.pi, math.pi)
        self.speed = 0.0
        self.energy = self.rng.uniform(50, 100)
        self.x, self.y = self._target()
        prev = ctx.state.vehicle(vehicle.id)
        if prev is not None and prev.floor == FLOOR and self.inside(prev.x, prev.y):
            self.x, self.y, self.heading, self.energy = (
                prev.x,
                prev.y,
                prev.heading,
                prev.energy_level,
            )

    def inside(self, x: float, y: float) -> bool:
        return bool(shapely.intersects_xy(self.warehouse.footprint, x, y))

    def _charger_spot(self) -> Point:
        """1.5 m inside the first corner of the footprint, towards the centre."""
        corner = self.warehouse.footprint.exterior.coords[0]
        centre = self.warehouse.footprint.centroid
        d = math.dist(corner, (centre.x, centre.y))
        t = 1.5 * math.sqrt(2) / d if d else 0.0
        return corner[0] + (centre.x - corner[0]) * t, corner[1] + (centre.y - corner[1]) * t

    def _target(self) -> Point:
        world = self.ctx.world
        docks = self.ctx.docks
        open_docks = docks.open_docks(self.warehouse.id) if docks else []
        if open_docks and self.rng.random() < DOCK_SHARE:
            room = self.rng.choice(open_docks)
        else:
            rooms = world.storage_rooms(self.warehouse.id) + world.docks_of(self.warehouse.id)
            if not rooms:
                return random_point_in(self.warehouse.footprint, self.rng, MARGIN)
            room = self.rng.choice(rooms)
        return random_point_in(room.polygon, self.rng, MARGIN)

    def _go(self, target: Point, cruise: float) -> None:
        self.follower = PathFollower([(self.x, self.y), target], cruise, speed_kmh=self.speed)
        self.phase = Phase.DRIVING

    # ------------------------------------------------------------ demo hooks (B-15)

    def force_route(self, points: list[Point], cruise_kmh: float, floor: int = 0) -> None:
        """Leave the normal routine: drive along `points` (e.g. out to a danger zone)."""
        self.follower = PathFollower([(self.x, self.y), *points], cruise_kmh, speed_kmh=self.speed)
        self.phase = Phase.FORCED
        self.floor = floor
        self.ctx.charging.pop(self.vehicle.id, None)

    @property
    def forced(self) -> bool:
        return self.phase == Phase.FORCED

    @property
    def driving(self) -> bool:
        return self.follower is not None

    def release(self) -> None:
        """Back to work inside the warehouse."""
        self.x, self.y = random_point_in(self.warehouse.footprint, self.rng, MARGIN)
        self.floor = FLOOR
        self.follower = None
        self.speed = 0.0
        self.phase, self.wait = Phase.IDLE, self.rng.uniform(*STOP_S)

    # ------------------------------------------------------------ step

    def step(self, now: datetime, dt: float, emit: Emit) -> None:
        match self.phase:
            case Phase.DRIVING | Phase.FORCED:
                f = self.follower
                if f is not None:
                    f.advance(dt)
                    self.x, self.y, self.heading, self.speed = f.x, f.y, f.heading, f.speed_kmh
                    self.energy -= DRAIN * dt
                    if f.done:
                        self.follower, self.speed = None, 0.0
                if self.follower is None and self.phase == Phase.DRIVING:
                    self._arrived()
            case Phase.CHARGING:
                self.energy += CHARGE_RATE * dt
                if self.energy >= CHARGED:
                    self.ctx.charging.pop(self.vehicle.id, None)
                    self.phase, self.wait = Phase.IDLE, self.rng.uniform(*STOP_S)
            case Phase.IDLE:
                self.wait -= dt
                if self.wait <= 0:
                    low = self.energy < LOW_BATTERY
                    self._go(self.charger if low else self._target(), self.cruise)
                    self.charging_trip = low
        moving = self.follower is not None
        self.ctx.state.put_vehicle(
            self.vehicle.id,
            x=self.x,
            y=self.y,
            heading=self.heading,
            speed=self.speed if moving else 0.0,
            energy_level=self.energy,
            status=VehicleStatus.MOVING if moving else VehicleStatus.IDLE,
            floor=self.floor,
        )

    def _arrived(self) -> None:
        if self.charging_trip:
            self.charging_trip = False
            self.phase = Phase.CHARGING
            self.ctx.charging[self.vehicle.id] = self.warehouse.id
        else:
            self.phase, self.wait = Phase.IDLE, self.rng.uniform(*STOP_S)
