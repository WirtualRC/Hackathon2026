"""Vehicles that just stand still: cars on their parking lot."""

import math
from datetime import datetime

from app.models.enums import VehicleStatus
from app.simulator.agents.base import Emit, SimContext
from app.simulator.geometry import random_point_in
from app.simulator.world import VehicleW


class ParkedAgent:
    """Stands at a fixed spot (a random point of its home zone, or `at`)."""

    def __init__(
        self,
        ctx: SimContext,
        vehicle: VehicleW,
        status: VehicleStatus = VehicleStatus.IDLE,
        at: tuple[float, float] | None = None,
    ) -> None:
        rng = ctx.child_rng()
        if ctx.state.vehicle(vehicle.id) is not None and at is None:
            return  # keep the position from before a world reload
        if at is None:
            zone = ctx.world.zones.get(vehicle.home_zone_id or 0)
            at = random_point_in(zone.polygon, rng, margin=3) if zone else (0.0, 0.0)
        ctx.state.put_vehicle(
            vehicle.id,
            x=at[0],
            y=at[1],
            heading=rng.choice((math.pi / 2, -math.pi / 2)),
            speed=0.0,
            energy_level=rng.uniform(60, 100),
            status=status,
        )

    def step(self, now: datetime, dt: float, emit: Emit) -> None:
        pass
