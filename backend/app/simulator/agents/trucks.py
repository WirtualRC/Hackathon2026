"""Trucks: arrive through the checkpoint (LPR), load or unload at a dock, leave.

The dispatcher creates a trip every 3-8 sim minutes when a truck and a dock are free.
"""

from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum

from app.core import bus as topics
from app.core.clock import to_epoch_ms
from app.models.enums import AccessDirection, VehicleStatus
from app.schemas.ws import CheckpointEvent, CheckpointMessage
from app.seed.generate_enterprise import make_plate
from app.simulator.agents.base import Emit, SimContext
from app.simulator.agents.docks import DockRegistry
from app.simulator.agents.driving import RoadVehicle
from app.simulator.agents.storage import Operation, StorageAgent
from app.simulator.world import RoomW, VehicleW

CRUISE_KMH = (15.0, 18.0)
GATE_STOP_IN_S = (10.0, 20.0)
GATE_STOP_OUT_S = (5.0, 10.0)
LOADING_S = (180.0, 480.0)
FUEL_DRAIN = 0.01  # %/s while moving
TRIP_INTERVAL_S = (180.0, 480.0)
# The first trips start soon after launch, so the demo shows trucks right away.
FIRST_TRIPS_S = ((10.0, 60.0), (60.0, 150.0))
COMFORT = (40.0, 85.0)  # % fill the dispatcher keeps warehouses in
# Warehouse code -> share of `load` trips when the fill is comfortable.
LOAD_SHARE = {"WH-1": 0.7, "WH-2": 0.3}


class Phase(StrEnum):
    OFFLINE = "offline"  # off the site
    ARRIVING = "arriving"  # gate_outside -> gate
    AT_GATE_IN = "at_gate_in"
    TO_DOCK = "to_dock"
    LOADING = "loading"
    TO_GATE = "to_gate"
    AT_GATE_OUT = "at_gate_out"
    LEAVING = "leaving"  # gate -> gate_outside


STATUS = {
    Phase.OFFLINE: VehicleStatus.OFFLINE,
    Phase.AT_GATE_IN: VehicleStatus.IDLE,
    Phase.AT_GATE_OUT: VehicleStatus.IDLE,
    Phase.LOADING: VehicleStatus.LOADING,
}


@dataclass
class Trip:
    warehouse_id: int
    dock: RoomW
    operation: Operation


class TruckAgent(RoadVehicle):
    def __init__(
        self, ctx: SimContext, vehicle: VehicleW, docks: DockRegistry, storage: StorageAgent
    ) -> None:
        rng = ctx.child_rng()
        roads = ctx.world.roads
        self.outside = roads.nodes_of_kind("gate_outside")[0]
        self.gate = roads.nodes_of_kind("gate")[0]
        prev = ctx.state.vehicle(vehicle.id)
        super().__init__(
            ctx, vehicle, rng, x=self.outside.x, y=self.outside.y, energy=rng.uniform(60, 100)
        )
        self.docks = docks
        self.storage = storage
        self.trip: Trip | None = None
        self.phase = Phase.OFFLINE
        self.wait = 0.0
        self.cruise = rng.uniform(*CRUISE_KMH)
        self.trips_done = 0
        # This trip the driver ignores speed limits on the site (B-11).
        self.speeding = False
        if prev is not None and prev.status != VehicleStatus.OFFLINE:
            # On the site when the world was reloaded: the trip is dropped, drive out.
            self.route_to(self.gate.id, self.cruise)
            self.phase = Phase.TO_GATE
        else:
            self.x, self.y = self.outside.xy

    @property
    def available(self) -> bool:
        return self.phase == Phase.OFFLINE and self.trip is None

    def assign(self, trip: Trip) -> None:
        self.trip = trip
        self.docks.book(trip.dock.id, self.vehicle.id)
        self.x, self.y = self.outside.xy
        self.energy = max(self.energy, self.rng.uniform(70, 100))  # refuelled off the site
        self.speeding = self.rng.random() < self.ctx.config.speeding_trip_p
        self.route_to(self.gate.id, self.cruise)
        self.phase = Phase.ARRIVING

    def finish_loading(self) -> None:
        """Leave the dock now (demo scenarios): the gate closes, the truck drives out."""
        if self.phase == Phase.LOADING:
            self.wait = 0.0

    def _drive_on_site(self, node_id: str) -> None:
        if self.speeding:
            fast = self.cruise * self.ctx.config.speeding_factor
            self.route_to(node_id, fast, obey_limits=False)
        else:
            self.route_to(node_id, self.cruise)

    def step(self, now: datetime, dt: float, emit: Emit) -> None:
        match self.phase:
            case Phase.ARRIVING | Phase.TO_DOCK | Phase.TO_GATE | Phase.LEAVING:
                self.energy -= FUEL_DRAIN * dt
                if self.drive(dt):
                    self._arrived(now, emit)
            case Phase.AT_GATE_IN | Phase.AT_GATE_OUT | Phase.LOADING:
                self.wait -= dt
                if self.wait <= 0:
                    self._waited(now, emit)
        self.publish(STATUS.get(self.phase, VehicleStatus.MOVING))

    def _arrived(self, now: datetime, emit: Emit) -> None:
        match self.phase:
            case Phase.ARRIVING:
                self.phase, self.wait = Phase.AT_GATE_IN, self.rng.uniform(*GATE_STOP_IN_S)
            case Phase.TO_DOCK:
                assert self.trip is not None
                self.docks.open(self.trip.dock.id, self.vehicle.id)
                cfg = self.ctx.config
                long = self.rng.random() < cfg.long_loading_p
                duration = cfg.long_loading_s if long else LOADING_S
                self.phase, self.wait = Phase.LOADING, self.rng.uniform(*duration)
            case Phase.TO_GATE:
                self.phase, self.wait = Phase.AT_GATE_OUT, self.rng.uniform(*GATE_STOP_OUT_S)
            case Phase.LEAVING:
                self.phase = Phase.OFFLINE
                self.trip = None
                self.trips_done += 1

    def _waited(self, now: datetime, emit: Emit) -> None:
        match self.phase:
            case Phase.AT_GATE_IN:
                assert self.trip is not None
                self._checkpoint(now, AccessDirection.IN, emit)
                dock_node = self.ctx.world.roads.node_by_ref("dock", self.trip.dock.code)
                assert dock_node is not None
                self._drive_on_site(dock_node.id)
                self.phase = Phase.TO_DOCK
            case Phase.LOADING:
                assert self.trip is not None
                self.storage.apply_trip(self.trip.warehouse_id, self.trip.operation, self.rng)
                self.docks.release(self.trip.dock.id)
                self._drive_on_site(self.gate.id)
                self.phase = Phase.TO_GATE
            case Phase.AT_GATE_OUT:
                self._checkpoint(now, AccessDirection.OUT, emit)
                self.route_to(self.outside.id, self.cruise)
                self.phase = Phase.LEAVING

    def _checkpoint(self, now: datetime, direction: AccessDirection, emit: Emit) -> None:
        camera = self.ctx.world.lpr(direction)
        if camera is None:
            return
        event = CheckpointEvent(
            ts=to_epoch_ms(now),
            sensor_id=camera.id,
            plate=self.vehicle.plate,
            vehicle_id=self.vehicle.id,
            direction=direction,
            recognized=True,
            allowed=True,
        )
        emit(topics.CHECKPOINT, CheckpointMessage(event=event))


class UnknownTrucks:
    """Now and then a truck with an unknown plate shows up at the checkpoint and is turned
    away: an LPR event without a vehicle (it never enters the site)."""

    def __init__(self, ctx: SimContext) -> None:
        self.ctx = ctx
        self.rng = ctx.child_rng()
        self.known = {v.plate for v in ctx.world.vehicles.values()}

    def step(self, now: datetime, dt: float, emit: Emit) -> None:
        if self.rng.random() < self.ctx.config.unknown_truck_per_hour * dt / 3600:
            self.arrive(now, emit)

    def arrive(self, now: datetime, emit: Emit) -> str | None:
        """Publish the refused arrival; returns the plate (demo scenarios use this too)."""
        camera = self.ctx.world.lpr(AccessDirection.IN)
        if camera is None:
            return None
        plate = make_plate(self.rng)
        while plate in self.known:
            plate = make_plate(self.rng)
        event = CheckpointEvent(
            ts=to_epoch_ms(now),
            sensor_id=camera.id,
            plate=plate,
            vehicle_id=None,
            direction=AccessDirection.IN,
            recognized=True,
            allowed=False,
        )
        emit(topics.CHECKPOINT, CheckpointMessage(event=event))
        return plate


class TripDispatcher:
    """Creates trips: a free truck, a free dock, an operation that keeps fill comfortable."""

    def __init__(
        self,
        ctx: SimContext,
        trucks: list[TruckAgent],
        docks: DockRegistry,
        storage: StorageAgent,
    ) -> None:
        self.ctx = ctx
        self.rng = ctx.child_rng()
        self.trucks = trucks
        self.docks = docks
        self.storage = storage
        self.queue = [self.rng.uniform(*span) for span in FIRST_TRIPS_S]
        self.next_in = self.queue.pop(0)
        # Warehouses that get no trips for now (a demo scenario, e.g. a fire).
        self.blocked: set[int] = set()

    def step(self, now: datetime, dt: float, emit: Emit) -> None:
        self.next_in -= dt
        if self.next_in > 0:
            return
        if self.dispatch() is None:
            self.next_in = 30.0  # nothing free: look again soon
        elif self.queue:
            self.next_in = self.queue.pop(0)
        else:
            self.next_in = self.rng.uniform(*TRIP_INTERVAL_S)

    def dispatch(self) -> Trip | None:
        free_trucks = [t for t in self.trucks if t.available]
        free_docks = [d for d in self.docks.free() if d.building_id not in self.blocked]
        if not free_trucks or not free_docks:
            return None
        warehouses = sorted({d.building_id for d in free_docks})
        weights = [1 + self._discomfort(w) / 5 for w in warehouses]
        warehouse_id = self.rng.choices(warehouses, weights)[0]
        dock = self.rng.choice(self.docks.free(warehouse_id))
        trip = Trip(warehouse_id, dock, self._operation(warehouse_id))
        self.rng.choice(free_trucks).assign(trip)
        return trip

    def _discomfort(self, warehouse_id: int) -> float:
        fill = self.storage.average(warehouse_id)
        return max(0.0, COMFORT[0] - fill) + max(0.0, fill - COMFORT[1])

    def _operation(self, warehouse_id: int) -> Operation:
        fill = self.storage.average(warehouse_id)
        if fill < COMFORT[0]:
            return Operation.UNLOAD
        if fill > COMFORT[1]:
            return Operation.LOAD
        code = self.ctx.world.buildings[warehouse_id].code
        load = self.rng.random() < LOAD_SHARE.get(code, 0.5)
        return Operation.LOAD if load else Operation.UNLOAD
