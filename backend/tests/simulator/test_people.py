import math
from datetime import UTC, datetime, timedelta

import pytest

from app.core import bus as topics
from app.core.presence import OFF_SITE, OUTDOOR, InRoom, PersonLocation, apply_access
from app.models.enums import AccessDirection, AccessReaderRole, RoomType, ShiftType
from app.schemas.ws import AccessEvent, AccessMessage
from app.simulator.agents.people import PeopleAgent
from app.simulator.config import SimConfig
from app.simulator.world import World
from tests.simulator.harness import CALM, START, Harness, make_harness

NO_FAULTS = CALM


def access_events(h: Harness) -> list[AccessEvent]:
    return [m.event for t, m in h.events if t == topics.ACCESS and isinstance(m, AccessMessage)]


def people(h: Harness) -> PeopleAgent:
    agent = h.sim.agent(PeopleAgent)
    assert agent is not None
    return agent


def on_site(agent: PeopleAgent) -> int:
    return sum(p.location != OFF_SITE for p in agent.people.values())


def at_local(h: Harness, hour: int, minute: int = 0) -> datetime:
    """The next moment with this Moscow wall time after START."""
    msk = START + timedelta(hours=3)
    target = msk.replace(hour=hour, minute=minute, second=0, microsecond=0)
    if target <= msk:
        target += timedelta(days=1)
    return (target - timedelta(hours=3)).replace(tzinfo=UTC)


def run_until(h: Harness, until: datetime, dt: float = 10.0) -> None:
    while h.clock.now() < until:
        h.step(dt)


def assert_never_in_forbidden_room(world: World, agent: PeopleAgent) -> None:
    for p in agent.people.values():
        if isinstance(p.location, InRoom):
            room = world.rooms[p.location.room_id]
            assert room.type == RoomType.CORRIDOR or room.id in world.allowed_rooms(p.emp), (
                p.emp.full_name,
                room.code,
            )


def test_start_places_people_on_shift(world: World) -> None:
    h = make_harness(world, config=NO_FAULTS)
    agent = people(h)
    events = access_events(h)
    assert h.first is not None
    # Everyone placed at once with the first tick's ts.
    assert events and {e.ts for e in events} == {h.first.ts}
    assert all(e.granted for e in events)
    placed = {p.emp.id for p in agent.people.values() if p.location != OFF_SITE}
    assert placed == {e.employee_id for e in events}
    # At 07:45 the night shift is still at work, office staff are not here yet.
    shifts = {world.employees[i].shift for i in placed}
    assert ShiftType.NIGHT in shifts and ShiftType.OFFICE not in shifts
    for emp_id in placed:
        assert agent.people[emp_id].location == InRoom(
            world.employees[emp_id].workplace_room_id or 0
        )


def test_events_rebuild_presence(world: World) -> None:
    """LiveState / history replay the events through core.presence and must agree."""
    h = make_harness(world, config=NO_FAULTS)
    run_until(h, at_local(h, 12))
    index = world.presence_index()
    locations: dict[int, PersonLocation] = {}
    for event in access_events(h):
        assert apply_access(locations, event, index)
    agent = people(h)
    for emp_id, p in agent.people.items():
        assert locations.get(emp_id, OFF_SITE) == p.location


def test_a_working_day(world: World) -> None:
    h = make_harness(world, config=NO_FAULTS)
    agent = people(h)
    run_until(h, at_local(h, 8, 30))
    events = access_events(h)
    turnstile = world.turnstile
    assert turnstile is not None
    gate = [e for e in events if e.sensor_id == turnstile.id]
    # Shift change: night shift leaves, day shift arrives.
    assert any(e.direction == AccessDirection.OUT for e in gate)
    assert sum(e.direction == AccessDirection.IN for e in gate) >= 10

    run_until(h, at_local(h, 12))
    day = on_site(agent)
    assert_never_in_forbidden_room(world, agent)
    run_until(h, at_local(h, 3))
    night = on_site(agent)
    assert day > night > 0
    assert_never_in_forbidden_room(world, agent)


def test_every_granted_entry_is_allowed(world: World) -> None:
    h = make_harness(world, config=SimConfig(fault_rate_per_hour=0, access_attempt_per_hour=0.5))
    run_until(h, at_local(h, 18))
    agent = people(h)
    events = access_events(h)
    denied = [e for e in events if not e.granted]
    assert denied  # attempts without access happen
    for e in events:
        reader = world.sensors[e.sensor_id]
        emp = world.employees[e.employee_id]
        at = datetime.fromtimestamp(e.ts / 1000, UTC)
        if e.direction == AccessDirection.IN:
            assert e.granted == world.can_access(emp, reader, at, agent.ctx.tz)
        assert e.room_id == reader.room_id and e.building_id == reader.building_id
        assert e.card_id == emp.card_id
    # Attempts happen at a room door or at the entrance of another building.
    roles = {world.reader_role(world.sensors[e.sensor_id]) for e in denied}
    assert roles <= {AccessReaderRole.ROOM, AccessReaderRole.BUILDING_ENTRANCE}
    assert AccessReaderRole.BUILDING_ENTRANCE in roles
    assert_never_in_forbidden_room(world, agent)
    # Turned away at a door, people go back to work: nobody is left standing outside.
    run_until(h, at_local(h, 18, 30))
    stuck = [p for p in agent.people.values() if p.location == OUTDOOR and not p.queue]
    assert len(stuck) <= 2


def test_people_visit_other_rooms(world: World) -> None:
    h = make_harness(world, config=NO_FAULTS)
    run_until(h, at_local(h, 14))
    agent = people(h)
    room_entries: dict[int, set[int]] = {}
    for e in access_events(h):
        if e.direction == AccessDirection.IN and e.room_id is not None and e.granted:
            room_entries.setdefault(e.employee_id, set()).add(e.room_id)
    visitors = [i for i, rooms in room_entries.items() if len(rooms) > 1]
    assert len(visitors) >= 5
    assert agent.people  # sanity


def test_walking_takes_time(world: World) -> None:
    h = make_harness(world, config=NO_FAULTS)
    run_until(h, at_local(h, 9, 30))
    turnstile = world.turnstile
    assert turnstile is not None and h.first is not None
    start_ts = h.first.ts  # placement at start skips the walk
    by_person: dict[int, list[AccessEvent]] = {}
    for e in access_events(h):
        by_person.setdefault(e.employee_id, []).append(e)
    checked = 0
    for events in by_person.values():
        for a, b in zip(events, events[1:], strict=False):
            arriving = a.sensor_id == turnstile.id and a.direction == AccessDirection.IN
            if arriving and a.ts > start_ts:
                entrance = world.sensors[b.sensor_id]
                distance = math.dist((entrance.x, entrance.y), (turnstile.x, turnstile.y))
                assert (b.ts - a.ts) / 1000 == pytest.approx(distance / 1.3, abs=0.01)
                checked += 1
    assert checked >= 10


def test_shift_windows(world: World) -> None:
    h = make_harness(world, config=NO_FAULTS)
    agent = people(h)
    day = (START + timedelta(hours=3)).date()
    for emp in world.employees.values():
        start, end = agent.shift_window(emp, day)
        assert end > start
        local_start = start.astimezone(agent.ctx.tz)
        expected = {ShiftType.DAY: 8, ShiftType.NIGHT: 20, ShiftType.OFFICE: 9}[emp.shift]
        nominal = local_start.replace(hour=expected, minute=0, second=0, microsecond=0)
        assert abs((local_start - nominal).total_seconds()) <= 20 * 60
        assert agent.shift_window(emp, day) == (start, end)  # stable


def test_reload_keeps_people_in_place(world: World) -> None:
    h = make_harness(world, config=NO_FAULTS)
    run_until(h, at_local(h, 10))
    before = {i: p.location for i, p in people(h).people.items()}
    count = len(h.events)
    h.sim.reload(world)
    h.step(0.0)
    assert {i: p.location for i, p in people(h).people.items()} == before
    assert len(h.events) == count  # no new placement burst
