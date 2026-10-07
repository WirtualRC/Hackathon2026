"""Agents of the simulation. `build_agents` creates all of them for a world."""

from app.models.enums import VehicleType
from app.simulator.agents.base import Agent, SimContext
from app.simulator.agents.cars import ParkedAgent
from app.simulator.agents.climate import ClimateAgent
from app.simulator.agents.docks import DockRegistry
from app.simulator.agents.electrocars import ElectrocarAgent
from app.simulator.agents.energy import EnergyAgent
from app.simulator.agents.faults import FaultsAgent
from app.simulator.agents.forklifts import ForkliftAgent, home_warehouse
from app.simulator.agents.people import PeopleAgent
from app.simulator.agents.smoke import SmokeAgent
from app.simulator.agents.storage import StorageAgent
from app.simulator.agents.trucks import TripDispatcher, TruckAgent, UnknownTrucks


def build_agents(ctx: SimContext) -> list[Agent]:
    """Vehicles first, then the sensors that depend on them (gates, chargers), faults last."""
    world = ctx.world
    ctx.docks = docks = DockRegistry(world, ctx.state)
    storage = StorageAgent(ctx)
    has_gate = bool(world.roads.nodes_of_kind("gate") and world.roads.nodes_of_kind("gate_outside"))
    agents: list[Agent] = []
    trucks: list[TruckAgent] = []
    for vehicle in world.vehicles.values():
        match vehicle.type:
            case VehicleType.ELECTROCAR:
                agents.append(ElectrocarAgent(ctx, vehicle))
            case VehicleType.TRUCK if has_gate:
                trucks.append(TruckAgent(ctx, vehicle, docks, storage))
            case VehicleType.FORKLIFT if (warehouse := home_warehouse(ctx, vehicle)) is not None:
                agents.append(ForkliftAgent(ctx, vehicle, warehouse))
            case _:
                agents.append(ParkedAgent(ctx, vehicle))
    agents += trucks
    agents.append(TripDispatcher(ctx, trucks, docks, storage))
    if has_gate:
        agents.append(UnknownTrucks(ctx))
    agents.append(PeopleAgent(ctx))
    agents += [storage, ClimateAgent(ctx), SmokeAgent(ctx), EnergyAgent(ctx)]
    # Last: a fault hides readings taken earlier in the same tick.
    agents.append(FaultsAgent(ctx))
    return agents
