"""Demo scenarios (B-15): bright, predictable situations for the presentation.

A scenario is a coroutine with steps in simulation time (`await sim.wait(seconds)`).
It acts only through agent hooks, so everything it causes goes out as ordinary bus
messages and is caught by the ordinary rules. `stop_all()` puts the world back to normal.
"""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass

from app.core.presence import OFF_SITE, InRoom
from app.models.enums import AccessDirection, BuildingType, RoomType
from app.simulator.agents.climate import ClimateAgent
from app.simulator.agents.electrocars import danger_zone
from app.simulator.agents.forklifts import ForkliftAgent
from app.simulator.agents.people import PeopleAgent
from app.simulator.agents.smoke import SmokeAgent
from app.simulator.agents.trucks import TripDispatcher, TruckAgent, UnknownTrucks
from app.simulator.engine import Simulator, get_simulator
from app.simulator.world import RoomW, SensorW

logger = logging.getLogger(__name__)

FIRE_BUILDING = "WH-1"
INTRUSION_BUILDING = "ADM-1"
COLD_BUILDING = "WH-3"
FORKLIFT_BUILDING = "WH-3"
COLD_JUMP = 1.5  # °C right away: the compressor stops, the room starts warming
COLD_RISE_PER_MIN = 1.0  # °C
COLD_RISE_MAX = 10.0  # °C above normal, then the scenario stops raising it


class ScenarioError(Exception):
    """The world lacks what the scenario needs (e.g. after editing the reference data)."""


def _agent[A](sim: Simulator, cls: type[A]) -> A:
    agent = sim.agent(cls)
    if agent is None:
        raise ScenarioError(f"no {cls.__name__} in the simulation")
    return agent


def _building_id(sim: Simulator, code: str) -> int:
    for b in sim.world.buildings.values():
        if b.code == code:
            return b.id
    raise ScenarioError(f"no building {code}")


# ---------------------------------------------------------------- fire


async def fire_warehouse(sim: Simulator) -> None:
    building = _building_id(sim, FIRE_BUILDING)
    _agent(sim, TripDispatcher).blocked.add(building)
    _agent(sim, SmokeAgent).ignite(building, ramp_s=60, peak=0.9)
    await sim.wait(50)  # smoke above 0.7: the fire alarm
    _agent(sim, PeopleAgent).evacuate(building, sim.clock.now(), within_s=120)
    docks = sim.ctx.docks
    for agent in sim.agents:
        if isinstance(agent, TruckAgent) and agent.trip and agent.trip.warehouse_id == building:
            agent.finish_loading()  # the truck leaves, the dock gate closes behind it
    if docks is not None:
        for dock in docks.open_docks(building):
            docks.close(dock.id)


def reset_fire(sim: Simulator) -> None:
    building = _building_id(sim, FIRE_BUILDING)
    _agent(sim, SmokeAgent).extinguish(building)
    _agent(sim, TripDispatcher).blocked.discard(building)
    people = _agent(sim, PeopleAgent)
    people.release([p.emp.id for p in people.people.values() if p.held])


# ---------------------------------------------------------------- night intrusion


def _server_room(sim: Simulator) -> RoomW:
    building = _building_id(sim, INTRUSION_BUILDING)
    rooms = [r for r in sim.world.rooms_of(building) if r.access_level >= 2]
    servers = [r for r in rooms if r.type == RoomType.SERVER]
    if not (servers or rooms):
        raise ScenarioError(f"no high-security room in {INTRUSION_BUILDING}")
    return (servers or rooms)[0]


async def night_intrusion(sim: Simulator) -> None:
    """A warehouse worker slips into the admin building behind someone and tries the
    server room three times: a critical unauthorized access."""
    world = sim.world
    people = _agent(sim, PeopleAgent)
    server = _server_room(sim)
    reader = world.reader_of_room(server.id)
    entrance = world.entrance_reader(server.building_id)
    turnstile = world.turnstile
    if reader is None or entrance is None or turnstile is None:
        raise ScenarioError("readers for the intrusion are missing")
    warehouses = {b.id for b in world.buildings.values() if b.type == BuildingType.WAREHOUSE}
    suspects = [
        p
        for p in people.people.values()
        if world.rooms.get(p.emp.workplace_room_id or 0) is not None
        and world.rooms[p.emp.workplace_room_id or 0].building_id in warehouses
        and server.id not in world.allowed_rooms(p.emp)
    ]
    if not suspects:
        raise ScenarioError("nobody to play the intruder")
    # Someone who is not at work right now looks most suspicious.
    suspects.sort(key=lambda p: p.location != OFF_SITE)
    person = people.hold(suspects[0].emp.id)

    def swipe(reader_: SensorW, direction: AccessDirection, granted: bool | None = None) -> None:
        people.pass_reader(person, reader_, direction, sim.clock.now(), sim.emit, granted)

    room = world.rooms.get(person.location.room_id) if isinstance(person.location, InRoom) else None
    if person.location == OFF_SITE:
        swipe(turnstile, AccessDirection.IN)
        await sim.wait(30)
    elif room is not None:
        for step in people.exit_passes(person, room):
            swipe(step.reader, step.direction)
            await sim.wait(10)
    swipe(entrance, AccessDirection.IN, granted=True)  # tailgating: the door was held open
    await sim.wait(15)
    for _ in range(3):
        swipe(reader, AccessDirection.IN)  # denied: no access to the server room
        await sim.wait(5)
    await sim.wait(20)
    people.release([person.emp.id])


def reset_intrusion(sim: Simulator) -> None:
    people = _agent(sim, PeopleAgent)
    people.release([p.emp.id for p in people.people.values() if p.held])


# ---------------------------------------------------------------- forklift


def _forklift(sim: Simulator) -> ForkliftAgent:
    building = _building_id(sim, FORKLIFT_BUILDING)
    for agent in sim.agents:
        if isinstance(agent, ForkliftAgent) and agent.warehouse.id == building:
            return agent
    raise ScenarioError(f"no forklift in {FORKLIFT_BUILDING}")


async def forklift_restricted_zone(sim: Simulator) -> None:
    """A forklift leaves its warehouse through a dock and races into the danger zone."""
    forklift = _forklift(sim)
    zone = danger_zone(sim.ctx)
    if zone is None:
        raise ScenarioError("no danger zone")
    roads = sim.world.roads
    docks = sim.world.docks_of(forklift.warehouse.id)
    min_x, min_y, max_x, _ = zone.polygon.bounds
    centre_x = zone.polygon.centroid.x
    doors = [n for d in docks if (n := roads.node_by_ref("dock", d.code)) is not None]
    if not doors:
        raise ScenarioError(f"no dock road at {FORKLIFT_BUILDING}")
    door = min(doors, key=lambda n: abs(n.x - centre_x))
    # Joyriding along the edge of the zone, clear of the building inside it.
    y = min_y + 6
    west, east = (min_x + 4, y), (max_x - 4, y)
    forklift.force_route([door.xy, (centre_x, y), west, east, west, (centre_x, y)], cruise_kmh=18)
    for _ in range(120):
        if not forklift.driving:
            break
        await sim.wait(1)
    await sim.wait(30)
    forklift.release()


def reset_forklift(sim: Simulator) -> None:
    for agent in sim.agents:
        if isinstance(agent, ForkliftAgent) and agent.forced:
            agent.release()


# ---------------------------------------------------------------- cold storage


async def cold_storage_failure(sim: Simulator) -> None:
    """A refrigeration unit fails: the cold room warms up by 1 °C per sim minute."""
    climate = _agent(sim, ClimateAgent)
    building = _building_id(sim, COLD_BUILDING)
    rooms = {r.id for r in sim.world.rooms_of(building) if r.type == RoomType.COLD_STORAGE}
    item = next((c for c in climate.items if c.sensor.room_id in rooms), None)
    if item is None:
        raise ScenarioError(f"no cold room sensor in {COLD_BUILDING}")
    elapsed = 0.0
    while True:
        offset = min(COLD_JUMP + COLD_RISE_PER_MIN * elapsed / 60, COLD_RISE_MAX)
        climate.set_offset(item.sensor.id, offset)
        if offset >= COLD_RISE_MAX:
            return
        before = sim.last_now
        await sim.wait(5)
        if before is not None and sim.last_now is not None:
            elapsed += (sim.last_now - before).total_seconds()


def reset_cold(sim: Simulator) -> None:
    _agent(sim, ClimateAgent).clear_offsets()


# ---------------------------------------------------------------- unknown truck


async def unknown_truck(sim: Simulator) -> None:
    if _agent(sim, UnknownTrucks).arrive(sim.clock.now(), sim.emit) is None:
        raise ScenarioError("no LPR camera at the checkpoint")


def reset_nothing(sim: Simulator) -> None:
    pass


# ---------------------------------------------------------------- registry


@dataclass(frozen=True)
class Scenario:
    name: str
    title: str
    description: str
    run: Callable[[Simulator], Awaitable[None]]
    reset: Callable[[Simulator], None]


SCENARIOS: dict[str, Scenario] = {
    s.name: s
    for s in (
        Scenario(
            "fire_warehouse",
            "Пожар на складе WH-1",
            "Дым растёт за минуту до пожара, люди эвакуируются, ворота доков закрываются.",
            fire_warehouse,
            reset_fire,
        ),
        Scenario(
            "night_intrusion",
            "Проникновение в серверную",
            "Сотрудник склада проходит в административный корпус и трижды пытается "
            "войти в серверную: критический инцидент доступа.",
            night_intrusion,
            reset_intrusion,
        ),
        Scenario(
            "forklift_restricted_zone",
            "Погрузчик в опасной зоне",
            "Погрузчик со склада WH-3 выезжает в опасную зону у энергоблока на скорости.",
            forklift_restricted_zone,
            reset_forklift,
        ),
        Scenario(
            "cold_storage_failure",
            "Отказ холодильной камеры",
            "Температура в камере WH-3 растёт на 1 °C в минуту. "
            "Запускать на скорости ×5 и выше, чтобы тревога пришла за минуту.",
            cold_storage_failure,
            reset_cold,
        ),
        Scenario(
            "unknown_truck",
            "Неизвестный грузовик на КПП",
            "Камера КПП не находит номер в справочнике, въезд запрещён.",
            unknown_truck,
            reset_nothing,
        ),
    )
}


class ScenarioRunner:
    def __init__(self, sim: Simulator) -> None:
        self.sim = sim
        self.tasks: dict[str, asyncio.Task[None]] = {}
        # Scenarios started since the last stop: their effects are undone by stop_all.
        self.touched: set[str] = set()

    def running(self) -> set[str]:
        return {name for name, task in self.tasks.items() if not task.done()}

    def run(self, name: str) -> Scenario:
        """Start (or restart) a scenario. KeyError for an unknown name."""
        scenario = SCENARIOS[name]
        task = self.tasks.pop(name, None)
        if task is not None and not task.done():
            task.cancel()
        if name in self.touched:
            self._reset(scenario)
        self.touched.add(name)
        self.tasks[name] = asyncio.create_task(self._run(scenario), name=f"scenario-{name}")
        return scenario

    async def _run(self, scenario: Scenario) -> None:
        try:
            await scenario.run(self.sim)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("scenario %s failed", scenario.name)

    def _reset(self, scenario: Scenario) -> None:
        try:
            scenario.reset(self.sim)
        except Exception:
            logger.exception("scenario %s: reset failed", scenario.name)

    def stop_all(self) -> list[str]:
        """Cancel running scenarios and undo what they did. Returns the names."""
        for task in self.tasks.values():
            task.cancel()
        self.tasks.clear()
        stopped = sorted(self.touched)
        for name in stopped:
            self._reset(SCENARIOS[name])
        self.touched.clear()
        return stopped


_runner: ScenarioRunner | None = None


def get_runner() -> ScenarioRunner | None:
    """The runner of the current simulator (None if the simulator is not running)."""
    global _runner
    sim = get_simulator()
    if sim is None:
        return None
    if _runner is None or _runner.sim is not sim:
        _runner = ScenarioRunner(sim)
    return _runner
