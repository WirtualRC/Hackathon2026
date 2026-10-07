"""Electrocars: drive between building entrances, recharge when the battery is low."""

from datetime import datetime
from enum import StrEnum

from app.models.enums import VehicleStatus, VehicleType
from app.simulator.agents.base import Emit, SimContext
from app.simulator.agents.driving import RoadVehicle
from app.simulator.world import RoadNode, VehicleW

DRAIN = 0.05  # %/s while moving
CHARGE_RATE = 0.5  # %/s on the charger
LOW_BATTERY = 25.0
CHARGED = 95.0
STOP_S = (30.0, 120.0)
CRUISE_KMH = (14.0, 18.0)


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
        if self.energy < LOW_BATTERY:
            self.target = self.ctx.world.roads.nodes_of_kind("charger")[0]
        else:
            here = self.ctx.world.roads.nearest_node(self.x, self.y)
            options = [n for n in electrocar_stops(self.ctx) if n.id != here.id]
            self.target = self.rng.choice(options)
        self.route_to(self.target.id, self.cruise)
        self.phase = Phase.DRIVING

    def _arrive(self) -> None:
        if self.target is not None and self.target.kind == "charger":
            self.phase = Phase.CHARGING
            buildings = self.ctx.world.buildings.values()
            garage = next((b.id for b in buildings if b.code == self.target.ref), 0)
            self.ctx.charging[self.vehicle.id] = garage
        else:
            self.phase, self.wait = Phase.IDLE, self.rng.uniform(*STOP_S)


def electrocar_stops(ctx: SimContext) -> list[RoadNode]:
    """Building entrances an electrocar may drive to (not inside forbidden zones)."""
    world = ctx.world
    return [
        n
        for n in world.roads.nodes_of_kind("entrance")
        if world.is_forbidden(VehicleType.ELECTROCAR, n.x, n.y) is None
    ]
