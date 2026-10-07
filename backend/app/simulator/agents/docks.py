"""Dock bookkeeping: which truck has a dock, and the dock gate sensors."""

from app.models.enums import BuildingType
from app.simulator.state import SimWorldState
from app.simulator.world import RoomW, World


class DockRegistry:
    """Docks of warehouses. A dock is booked for a whole trip; its gate opens while the
    truck stands there. Gate readings go out only when they change."""

    def __init__(self, world: World, state: SimWorldState) -> None:
        self.world = world
        self.state = state
        self.docks: dict[int, RoomW] = {
            dock.id: dock
            for b in world.buildings.values()
            if b.type == BuildingType.WAREHOUSE
            for dock in world.docks_of(b.id)
            if world.roads.node_by_ref("dock", dock.code) is not None
        }
        self.booked: dict[int, int] = {}  # dock room id -> vehicle id
        self.open_by: dict[int, int] = {}  # dock room id -> vehicle id at the open gate
        # A reload drops trips in progress: start with every gate closed.
        for dock_id in self.docks:
            self._set_gate(dock_id, None)

    def free(self, building_id: int | None = None) -> list[RoomW]:
        return [
            d
            for d in self.docks.values()
            if d.id not in self.booked and (building_id is None or d.building_id == building_id)
        ]

    def book(self, dock_id: int, vehicle_id: int) -> None:
        if dock_id in self.booked:
            raise ValueError(f"dock {dock_id} is already booked")
        self.booked[dock_id] = vehicle_id

    def release(self, dock_id: int) -> None:
        self.close(dock_id)
        self.booked.pop(dock_id, None)

    def open(self, dock_id: int, vehicle_id: int) -> None:
        self.open_by[dock_id] = vehicle_id
        self._set_gate(dock_id, vehicle_id)

    def close(self, dock_id: int) -> None:
        if self.open_by.pop(dock_id, None) is not None:
            self._set_gate(dock_id, None)

    def is_open(self, dock_id: int) -> bool:
        return dock_id in self.open_by

    def open_docks(self, building_id: int) -> list[RoomW]:
        return [self.docks[d] for d in self.open_by if self.docks[d].building_id == building_id]

    def _set_gate(self, dock_id: int, vehicle_id: int | None) -> None:
        gate = self.world.gate_of_dock(dock_id)
        if gate is not None:
            value = 1.0 if vehicle_id is not None else 0.0
            self.state.set_sensor(gate.id, value, {"occupied_by_vehicle_id": vehicle_id})
