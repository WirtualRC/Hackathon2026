"""People: shifts, the turnstile, building entrances and room readers (access events).

Every move is an AccessEvent, and a person's location changes through the same
core.presence.next_location that LiveState and history use, so they always agree.
"""

import math
from collections import deque
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from random import Random

from app.core import bus as topics
from app.core.clock import to_epoch_ms
from app.core.presence import OFF_SITE, OUTDOOR, InRoom, Outdoor, PersonLocation, next_location
from app.models.enums import AccessDirection, RoomType, ShiftType
from app.schemas.ws import AccessEvent, AccessMessage
from app.simulator.agents.base import Emit, SimContext
from app.simulator.geometry import Point
from app.simulator.world import EmployeeW, RoomW, SensorW

IN, OUT = AccessDirection.IN, AccessDirection.OUT

# Shift -> (start hour, end hour), local time; end <= start means the next day.
SHIFTS = {ShiftType.DAY: (8, 20), ShiftType.NIGHT: (20, 8), ShiftType.OFFICE: (9, 18)}
ARRIVE_JITTER_MIN = 20.0
LEAVE_JITTER_MIN = 15.0
CORRIDOR_S = (10.0, 30.0)  # entrance -> room door
DOOR_S = (5.0, 15.0)  # room -> room on the same floor
VISIT_EVERY_MIN = (20.0, 60.0)
VISIT_P = 0.4
VISIT_MIN = (5.0, 20.0)
DENIED_PAUSE = timedelta(minutes=1)  # after a denied pass on the way, before going on


@dataclass(frozen=True, slots=True)
class Pass:
    """A planned pass through a reader, `delay` seconds after the previous one."""

    delay: float
    reader: SensorW
    direction: AccessDirection


@dataclass
class Person:
    emp: EmployeeW
    rng: Random
    location: PersonLocation = OFF_SITE
    pos: Point = (0.0, 0.0)
    queue: deque[tuple[datetime, Pass]] = field(default_factory=deque)
    next_visit: datetime | None = None
    visit_until: datetime | None = None
    # No new plans before this time (after a denied pass on the way).
    paused_until: datetime | None = None
    # Demo scenarios (B-15): stay where you are, make no plans.
    held: bool = False


class PeopleAgent:
    def __init__(self, ctx: SimContext) -> None:
        self.ctx = ctx
        self.rng = ctx.child_rng()
        self.seed = self.rng.getrandbits(32)
        self.started = False
        self._windows: dict[tuple[int, date], tuple[datetime, datetime]] = {}
        turnstile = ctx.world.turnstile
        self.turnstile = turnstile
        self.people: dict[int, Person] = {}
        for emp in ctx.world.employees.values():
            person = Person(emp=emp, rng=Random(self.rng.getrandbits(64)))
            person.location = ctx.state.people.get(emp.id, OFF_SITE)
            if turnstile is not None:
                person.pos = (turnstile.x, turnstile.y)
            self.people[emp.id] = person

    # ------------------------------------------------------------ schedule

    def shift_window(self, emp: EmployeeW, day: date) -> tuple[datetime, datetime]:
        """Arrival and departure for the shift that starts on local date `day`."""
        key = (emp.id, day)
        if key in self._windows:
            return self._windows[key]
        start_h, end_h = SHIFTS[emp.shift]
        jitter = Random(f"{self.seed}:{emp.id}:{day.isoformat()}")
        tz = self.ctx.tz
        start = datetime.combine(day, time(start_h), tz)
        end_day = day + timedelta(days=1) if end_h <= start_h else day
        end = datetime.combine(end_day, time(end_h), tz)
        start += timedelta(minutes=jitter.uniform(-ARRIVE_JITTER_MIN, ARRIVE_JITTER_MIN))
        end += timedelta(minutes=jitter.uniform(-LEAVE_JITTER_MIN, LEAVE_JITTER_MIN))
        self._windows[key] = (start, end)
        return start, end

    def on_shift(self, emp: EmployeeW, now: datetime) -> bool:
        today = now.astimezone(self.ctx.tz).date()
        for day in (today - timedelta(days=1), today):
            start, end = self.shift_window(emp, day)
            if start <= now < end:
                return True
        return False

    # ------------------------------------------------------------ routes

    def _room(self, location: PersonLocation) -> RoomW | None:
        return self.ctx.world.rooms.get(location.room_id) if isinstance(location, InRoom) else None

    def _door(self, room: RoomW) -> SensorW | None:
        """The room's reader, or None for a corridor (no door to pass)."""
        if room.type == RoomType.CORRIDOR:
            return None
        return self.ctx.world.reader_of_room(room.id)

    def _walk(self, a: Point, b: SensorW) -> float:
        return math.dist(a, (b.x, b.y)) / self.ctx.config.walk_speed

    def exit_passes(self, p: Person, room: RoomW) -> list[Pass]:
        """From a room to the street."""
        passes: list[Pass] = []
        door = self._door(room)
        if door is not None:
            passes.append(Pass(0.0, door, OUT))
        entrance = self.ctx.world.entrance_reader(room.building_id)
        if entrance is not None:
            passes.append(Pass(p.rng.uniform(*CORRIDOR_S) if passes else 0.0, entrance, OUT))
        return passes

    def _enter(self, p: Person, target: RoomW, start: Point) -> list[Pass]:
        """From the street at `start` into `target`."""
        entrance = self.ctx.world.entrance_reader(target.building_id)
        if entrance is None:
            return []
        passes = [Pass(self._walk(start, entrance), entrance, IN)]
        door = self._door(target)
        if door is not None:
            passes.append(Pass(p.rng.uniform(*CORRIDOR_S), door, IN))
        return passes

    def route_to(self, p: Person, target: RoomW) -> list[Pass]:
        """Passes from where the person is now into `target`."""
        world = self.ctx.world
        match p.location:
            case InRoom(room_id) if room_id == target.id:
                return []
            case InRoom(room_id):
                room = world.rooms[room_id]
                if room.building_id == target.building_id:
                    passes = []
                    door = self._door(room)
                    if door is not None:
                        passes.append(Pass(0.0, door, OUT))
                    target_door = self._door(target)
                    if target_door is not None:
                        passes.append(Pass(p.rng.uniform(*DOOR_S), target_door, IN))
                    return passes
                exit_ = self.exit_passes(p, room)
                entrance = world.entrance_reader(room.building_id)
                start = (entrance.x, entrance.y) if entrance else p.pos
                return exit_ + self._enter(p, target, start)
            case Outdoor():
                return self._enter(p, target, p.pos)
        if self.turnstile is None:
            return []
        start = (self.turnstile.x, self.turnstile.y)
        return [Pass(0.0, self.turnstile, IN), *self._enter(p, target, start)]

    def route_off_site(self, p: Person) -> list[Pass]:
        if self.turnstile is None:
            return []
        passes: list[Pass] = []
        start = p.pos
        room = self._room(p.location)
        if room is not None:
            passes = self.exit_passes(p, room)
            if passes:
                start = (passes[-1].reader.x, passes[-1].reader.y)
        elif p.location == OFF_SITE:
            return []
        return [*passes, Pass(self._walk(start, self.turnstile), self.turnstile, OUT)]

    def plan(self, p: Person, now: datetime, passes: list[Pass]) -> None:
        at = now
        for step in passes:
            at += timedelta(seconds=step.delay)
            p.queue.append((at, step))

    # ------------------------------------------------------------ events

    def pass_reader(
        self,
        p: Person,
        reader: SensorW,
        direction: AccessDirection,
        at: datetime,
        emit: Emit,
        granted: bool | None = None,
    ) -> bool:
        """Swipe the card; the location follows core.presence. Returns `granted`."""
        role = self.ctx.world.reader_role(reader)
        if role is None or reader.building_id is None:
            return False
        if granted is None:
            # Exits are always open; entries are checked against the access group.
            granted = direction == OUT or self.ctx.world.can_access(p.emp, reader, at, self.ctx.tz)
        event = AccessEvent(
            ts=to_epoch_ms(at),
            employee_id=p.emp.id,
            card_id=p.emp.card_id,
            sensor_id=reader.id,
            room_id=reader.room_id,
            building_id=reader.building_id,
            direction=direction,
            granted=granted,
        )
        emit(topics.ACCESS, AccessMessage(event=event))
        world = self.ctx.world

        def room_floor(room_id: int) -> int | None:
            room = world.rooms.get(room_id)
            return room.floor if room else None

        def corridor_of(building_id: int, floor: int) -> int | None:
            corridor = world.corridor_of(building_id, floor)
            return corridor.id if corridor else None

        p.location = next_location(p.location, event, role, corridor_of, room_floor)
        p.pos = (reader.x, reader.y)
        self.ctx.state.people[p.emp.id] = p.location
        return granted

    # ------------------------------------------------------------ demo hooks (B-15)

    def inside(self, building_id: int) -> list[Person]:
        return [
            p
            for p in self.people.values()
            if (room := self._room(p.location)) is not None and room.building_id == building_id
        ]

    def evacuate(self, building_id: int, now: datetime, within_s: float = 120.0) -> list[int]:
        """Everyone inside leaves the building within about `within_s` seconds and waits
        outside until `release()`. Returns the employee ids."""
        ids = []
        for p in self.inside(building_id):
            room = self._room(p.location)
            assert room is not None
            p.queue.clear()
            p.visit_until = None
            p.held = True
            self.plan(
                p,
                now + timedelta(seconds=p.rng.uniform(0, within_s / 2)),
                self.exit_passes(p, room),
            )
            ids.append(p.emp.id)
        return ids

    def hold(self, employee_id: int) -> Person:
        """Take a person out of their routine (a scenario moves them by hand)."""
        p = self.people[employee_id]
        p.queue.clear()
        p.visit_until = None
        p.held = True
        return p

    def release(self, employee_ids: list[int] | None = None) -> None:
        """Back to the routine (to work, or home if the shift is over)."""
        for p in self.people.values():
            if employee_ids is None or p.emp.id in employee_ids:
                p.held = False

    # ------------------------------------------------------------ step

    def step(self, now: datetime, dt: float, emit: Emit) -> None:
        first, self.started = not self.started, True
        for p in self.people.values():
            if first and p.emp.id not in self.ctx.state.people:
                self._place(p, now, emit)
                continue
            self._run_queue(p, now, emit)
            if not p.queue and not p.held:
                self._decide(p, now, dt, emit)

    def _place(self, p: Person, now: datetime, emit: Emit) -> None:
        """Start of the simulation: people on shift are already at work. Their passes go
        out at once with the current ts, so presence is rebuilt from events (also in history)."""
        self.ctx.state.people[p.emp.id] = p.location
        workplace = self.ctx.world.rooms.get(p.emp.workplace_room_id or 0)
        if workplace is None or not self.on_shift(p.emp, now):
            return
        for step in self.route_to(p, workplace):
            if not self.pass_reader(p, step.reader, step.direction, now, emit):
                break
        p.next_visit = now + timedelta(minutes=p.rng.uniform(*VISIT_EVERY_MIN))

    def _run_queue(self, p: Person, now: datetime, emit: Emit) -> None:
        while p.queue and p.queue[0][0] <= now:
            at, step = p.queue.popleft()
            if not self.pass_reader(p, step.reader, step.direction, at, emit):
                p.queue.clear()  # denied: the rest of the route makes no sense
                p.paused_until = at + DENIED_PAUSE

    def _decide(self, p: Person, now: datetime, dt: float, emit: Emit) -> None:
        if p.paused_until is not None and now < p.paused_until:
            return
        world = self.ctx.world
        workplace = world.rooms.get(p.emp.workplace_room_id or 0)
        if not self.on_shift(p.emp, now) or workplace is None:
            if p.location != OFF_SITE:
                p.visit_until = p.next_visit = None
                self.plan(p, now, self.route_off_site(p))
            return
        if p.location == OFF_SITE or p.location == OUTDOOR:
            self.plan(p, now, self.route_to(p, workplace))
            p.next_visit = now + timedelta(minutes=p.rng.uniform(*VISIT_EVERY_MIN))
            return
        if p.visit_until is not None:
            if now >= p.visit_until:
                p.visit_until = None
                self.plan(p, now, self.route_to(p, workplace))
            return
        if p.next_visit is not None and now >= p.next_visit:
            p.next_visit = now + timedelta(minutes=p.rng.uniform(*VISIT_EVERY_MIN))
            target = self._visit_target(p, workplace)
            if target is not None and p.rng.random() < VISIT_P:
                passes = self.route_to(p, target)
                self.plan(p, now, passes)
                travel = sum(s.delay for s in passes)
                p.visit_until = now + timedelta(seconds=travel, minutes=p.rng.uniform(*VISIT_MIN))
            return
        self._maybe_try_forbidden(p, now, dt, emit)

    def _visit_target(self, p: Person, workplace: RoomW) -> RoomW | None:
        rooms = self.ctx.world.rooms
        options = [
            rooms[r]
            for r in sorted(self.ctx.world.allowed_rooms(p.emp))
            if r in rooms and r != workplace.id and self._door(rooms[r]) is not None
        ]
        return p.rng.choice(options) if options else None

    def _maybe_try_forbidden(self, p: Person, now: datetime, dt: float, emit: Emit) -> None:
        """Now and then someone tries a door they have no access to: a room in the same
        building (and stays put), or else another building (walks there, is turned away
        and comes back)."""
        room = self._room(p.location)
        rate = self.ctx.config.access_attempt_per_hour
        if room is None or p.rng.random() >= rate * dt / 3600:
            return
        world = self.ctx.world
        allowed = world.allowed_rooms(p.emp)
        doors = [
            door
            for r in world.rooms_of(room.building_id)
            if r.id not in allowed and (door := self._door(r)) is not None
        ]
        if doors:
            self.pass_reader(p, p.rng.choice(doors), IN, now, emit)
            return
        entrances = [
            e
            for b in world.buildings.values()
            if b.id != room.building_id
            and (e := world.entrance_reader(b.id)) is not None
            and not world.can_access(p.emp, e, now, self.ctx.tz)
        ]
        if not entrances:
            return
        entrance = p.rng.choice(entrances)
        passes = self.exit_passes(p, room)
        start = (passes[-1].reader.x, passes[-1].reader.y) if passes else p.pos
        # Denied at the door: the plan stops there, and the person goes back to work.
        self.plan(p, now, [*passes, Pass(self._walk(start, entrance), entrance, IN)])
