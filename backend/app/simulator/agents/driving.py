"""Common part of vehicles that drive on the road graph (electrocars, trucks)."""

from random import Random

from app.models.enums import VehicleStatus
from app.simulator.agents.base import SimContext
from app.simulator.agents.motion import PathFollower
from app.simulator.geometry import Point
from app.simulator.world import VehicleW


class RoadVehicle:
    def __init__(
        self,
        ctx: SimContext,
        vehicle: VehicleW,
        rng: Random,
        *,
        x: float,
        y: float,
        energy: float,
        heading: float = 0.0,
    ) -> None:
        self.ctx = ctx
        self.vehicle = vehicle
        self.rng = rng
        self.x, self.y = x, y
        self.heading = heading
        self.speed = 0.0
        self.energy = energy
        self.follower: PathFollower | None = None
        # Resume from the state left by a previous simulator (world reload).
        prev = ctx.state.vehicle(vehicle.id)
        if prev is not None:
            self.x, self.y, self.heading = prev.x, prev.y, prev.heading
            self.energy = prev.energy_level

    @property
    def xy(self) -> Point:
        return self.x, self.y

    def route_to(
        self,
        node_id: str,
        cruise_kmh: float,
        *,
        obey_limits: bool = True,
        via: list[Point] | None = None,
    ) -> None:
        """Drive from the current position to a road node (optionally through `via`)."""
        roads = self.ctx.world.roads
        start = roads.nearest_node(self.x, self.y)
        if via:
            # A detour off the graph: by road to the node nearest to the detour, through
            # its points, back to the roads at the node nearest to its end.
            leave = roads.nearest_node(*via[0])
            rejoin = roads.nearest_node(*via[-1])
            points = [
                self.xy,
                *roads.path(start.id, leave.id),
                *via,
                *roads.path(rejoin.id, node_id),
            ]
        else:
            points = [self.xy, *roads.path(start.id, node_id)]
        self.drive_along(points, cruise_kmh, obey_limits=obey_limits)

    def drive_along(
        self, points: list[Point], cruise_kmh: float, *, obey_limits: bool = True
    ) -> None:
        cruise = min(cruise_kmh, self.vehicle.max_speed)
        limit = self.ctx.world.speed_limit_at if obey_limits else None
        self.follower = PathFollower(points, cruise, limit, speed_kmh=self.speed)

    def drive(self, dt: float) -> bool:
        """Advance along the current route. True once the route is finished."""
        f = self.follower
        if f is None:
            self.speed = 0.0
            return True
        f.advance(dt)
        self.x, self.y, self.heading, self.speed = f.x, f.y, f.heading, f.speed_kmh
        if f.done:
            self.follower = None
            self.speed = 0.0
            return True
        return False

    def publish(self, status: VehicleStatus, floor: int = 0) -> None:
        self.ctx.state.put_vehicle(
            self.vehicle.id,
            x=self.x,
            y=self.y,
            heading=self.heading,
            speed=self.speed if status == VehicleStatus.MOVING else 0.0,
            energy_level=self.energy,
            status=status,
            floor=floor,
        )
