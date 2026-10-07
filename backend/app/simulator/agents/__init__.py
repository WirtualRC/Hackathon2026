"""Agents of the simulation. `build_agents` creates all of them for a world."""

from app.models.enums import VehicleStatus, VehicleType
from app.simulator.agents.base import Agent, SimContext
from app.simulator.agents.cars import ParkedAgent
from app.simulator.agents.electrocars import ElectrocarAgent


def build_agents(ctx: SimContext) -> list[Agent]:
    """One agent per vehicle (by type), then the stationary sensors and people."""
    agents: list[Agent] = []
    gate_outside = ctx.world.roads.nodes_of_kind("gate_outside")
    for vehicle in ctx.world.vehicles.values():
        match vehicle.type:
            case VehicleType.ELECTROCAR:
                agents.append(ElectrocarAgent(ctx, vehicle))
            case VehicleType.TRUCK if gate_outside:
                # TODO(B-05): trucks run trips; until then they wait outside the gate.
                outside = gate_outside[0].xy
                agents.append(ParkedAgent(ctx, vehicle, VehicleStatus.OFFLINE, at=outside))
            case _:
                agents.append(ParkedAgent(ctx, vehicle))
    return agents
