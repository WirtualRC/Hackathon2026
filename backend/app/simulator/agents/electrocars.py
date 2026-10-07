"""Electrocars: drive between building entrances, recharge when the battery is low."""

import math
from datetime import datetime
from enum import StrEnum

from app.models.enums import VehicleStatus, VehicleType, ZoneType
from app.simulator.agents.base import Emit, SimContext
from app.simulator.agents.driving import RoadVehicle
from app.simulator.geometry import random_point_in
from app.simulator.world import RoadNode, VehicleW, ZoneW

DRAIN = 0.05  # %/s while moving
CHARGE_RATE = 0.5  # %/s on the charger
LOW_BATTERY = 25.0
CHARGED = 95.0
STOP_S = (30.0, 120.0)
CRUISE_KMH = (14.0, 18.0)
CHARGER_CLEARANCE = 10.0  # m, matches the vehicle_idle rule


class Phase(StrEnum):
    IDLE = "idle"
    DRIVING = "driving"
    CHARGING = "charging"


class ElectrocarAgent(RoadVehicle):
    def __init__(self, ctx: SimContext, vehicle: VehicleW) -> None:
        rng = ctx.child_rng()
        start = rng.choice(electrocar_stops(ctx))
        super().__init__(ctx, vehicle, rng, x=start.x, y=start.y, energy=rng.uniform(40, 100))
        self.phase = Phase.IDLE
        self.wait = self.rng.uniform(0, 60)
        self.target: RoadNode | None = None
        self.cruise = self.rng.uniform(*CRUISE_KMH)
        # Set for an off-road stop (B-11): how long to stand there.
        self.stop_s: float | None = None

    def step(self, now: datetime, dt: float, emit: Emit) -> None:
        match self.phase:
            case Phase.DRIVING:
                arrived = self.drive(dt)
                self.energy -= DRAIN * dt
                if arrived:
                    self._arrive()
            case Phase.CHARGING:
                self.energy += CHARGE_RATE * dt
                if self.energy >= CHARGED:
                    self.ctx.charging.pop(self.vehicle.id, None)
                    self.phase, self.wait = Phase.IDLE, self.rng.uniform(5, 20)
            case Phase.IDLE:
                self.wait -= dt
                if self.wait <= 0:
                    self._depart()
                    self.drive(min(-self.wait, dt))  # the rest of the tick on the road
        status = VehicleStatus.MOVING if self.phase == Phase.DRIVING else VehicleStatus.IDLE
        self.publish(status)

    def _depart(self) -> None:
        cfg, world = self.ctx.config, self.ctx.world
        here = world.roads.nearest_node(self.x, self.y)
        if self.energy < LOW_BATTERY:
            self.target = world.roads.nodes_of_kind("charger")[0]
        elif self.rng.random() < cfg.idle_offroad_p and (spots := offroad_stops(self.ctx)):
            self.target = self.rng.choice([n for n in spots if n.id != here.id] or spots)
            self.stop_s = self.rng.uniform(*cfg.idle_offroad_s)
        else:
            options = [n for n in electrocar_stops(self.ctx) if n.id != here.id]
            self.target = self.rng.choice(options)
        via = None
        danger = danger_zone(self.ctx)
        if danger is not None and self.rng.random() < cfg.danger_shortcut_p:
            via = [random_point_in(danger.polygon, self.rng, margin=5)]
        if self.rng.random() < cfg.speeding_trip_p:
            cruise = self.cruise * cfg.speeding_factor
            self.route_to(self.target.id, cruise, obey_limits=False, via=via)
        else:
            self.route_to(self.target.id, self.cruise, via=via)
        self.phase = Phase.DRIVING

    def _arrive(self) -> None:
        if self.target is not None and self.target.kind == "charger":
            self.phase = Phase.CHARGING
            buildings = self.ctx.world.buildings.values()
            garage = next((b.id for b in buildings if b.code == self.target.ref), 0)
            self.ctx.charging[self.vehicle.id] = garage
        else:
            wait = self.stop_s if self.stop_s is not None else self.rng.uniform(*STOP_S)
            self.phase, self.wait, self.stop_s = Phase.IDLE, wait, None


def electrocar_stops(ctx: SimContext) -> list[RoadNode]:
    """Building entrances an electrocar may drive to (not inside forbidden zones)."""
    world = ctx.world
    return [
        n
        for n in world.roads.nodes_of_kind("entrance")
        if world.is_forbidden(VehicleType.ELECTROCAR, n.x, n.y) is None
    ]


def offroad_stops(ctx: SimContext) -> list[RoadNode]:
    """Junctions where standing is a violation: no parking / loading zone, no charger."""
    world = ctx.world
    chargers = world.roads.nodes_of_kind("charger")
    allowed = (ZoneType.PARKING, ZoneType.LOADING)
    return [
        n
        for n in world.roads.nodes_of_kind("junction")
        if not any(z.type in allowed for z in world.zones_at(n.x, n.y))
        and world.is_forbidden(VehicleType.ELECTROCAR, n.x, n.y) is None
        and all(math.dist(c.xy, n.xy) > 2 * CHARGER_CLEARANCE for c in chargers)
    ]


def danger_zone(ctx: SimContext) -> ZoneW | None:
    """The danger zone electrocars are not allowed in (the B-11 shortcut goes through it)."""
    return next(
        (
            z
            for z in ctx.world.zones.values()
            if z.type == ZoneType.DANGER and VehicleType.ELECTROCAR not in z.allowed_vehicle_types
        ),
        None,
    )
