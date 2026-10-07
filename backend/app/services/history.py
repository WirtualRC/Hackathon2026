"""History chunks and event logs from the hypertables, in the live WebSocket format."""

from collections.abc import Iterable
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import and_, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import to_epoch_ms
from app.core.presence import PersonLocation, apply_access, build_presence_map
from app.models import AccessEventRow, CheckpointEventRow, Incident
from app.schemas.history import HistoryChunk, HistoryEvent, HistoryInitial
from app.schemas.ws import (
    AccessEvent,
    AccessMessage,
    CheckpointEvent,
    CheckpointMessage,
    IncidentDTO,
    IncidentMessage,
    SensorState,
    TickMessage,
    VehicleState,
)
from app.services.incidents import incident_as_of, incident_to_dto
from app.services.world_index import load_presence_index

MAX_SPAN_MS = 15 * 60 * 1000
SENSOR_LOOKBACK = timedelta(hours=1)
PRESENCE_LOOKBACK = timedelta(hours=24)
EVENT_TYPES = ("access", "checkpoint", "incident")


def ms_to_dt(ms: int) -> datetime:
    return datetime.fromtimestamp(ms / 1000, UTC)


VEHICLE_BUCKETS = text("""
    SELECT time_bucket(make_interval(secs => :step), ts) AS bucket, vehicle_id,
           last(x, ts) AS x, last(y, ts) AS y, last(floor, ts) AS floor,
           last(heading, ts) AS heading, last(speed, ts) AS speed,
           last(energy_level, ts) AS energy_level, last(status, ts) AS status
    FROM vehicle_positions
    WHERE ts >= :from_ts AND ts < :to_ts
    GROUP BY bucket, vehicle_id
    ORDER BY bucket, vehicle_id
""")

SENSOR_BUCKETS = text("""
    SELECT time_bucket(make_interval(secs => :step), ts) AS bucket, sensor_id,
           last(value, ts) AS value, last(payload, ts) AS payload, last(status, ts) AS status
    FROM sensor_readings
    WHERE ts >= :from_ts AND ts < :to_ts
    GROUP BY bucket, sensor_id
    ORDER BY bucket, sensor_id
""")

SENSORS_BEFORE = text("""
    SELECT DISTINCT ON (sensor_id) sensor_id, value, payload, status
    FROM sensor_readings
    WHERE ts < :before AND ts >= :since
    ORDER BY sensor_id, ts DESC
""")


def _sensor_state(row: Any) -> SensorState:
    return SensorState(
        id=row.sensor_id, value=row.value, payload=row.payload or {}, status=row.status
    )


def access_event(row: AccessEventRow) -> AccessEvent:
    return AccessEvent(
        ts=to_epoch_ms(row.ts),
        employee_id=row.employee_id,
        card_id=row.card_id,
        sensor_id=row.sensor_id,
        room_id=row.room_id,
        building_id=row.building_id,
        direction=row.direction,
        granted=row.granted,
    )


def checkpoint_event(row: CheckpointEventRow) -> CheckpointEvent:
    return CheckpointEvent(
        ts=to_epoch_ms(row.ts),
        sensor_id=row.sensor_id,
        plate=row.plate,
        vehicle_id=row.vehicle_id,
        direction=row.direction,
        recognized=row.recognized,
        allowed=row.allowed,
    )


def event_ts(event: HistoryEvent) -> int:
    """Same rule as frontend store/liveState.incidentEventTs."""
    match event:
        case AccessMessage() | CheckpointMessage():
            return event.event.ts
        case IncidentMessage(action="created"):
            return event.incident.started_at
        case IncidentMessage():
            inc = event.incident
            return inc.resolved_at or inc.acknowledged_at or inc.started_at


async def sensors_before(session: AsyncSession, t: datetime) -> dict[int, SensorState]:
    rows = await session.execute(SENSORS_BEFORE, {"before": t, "since": t - SENSOR_LOOKBACK})
    return {row.sensor_id: _sensor_state(row) for row in rows}


async def presence_at(session: AsyncSession, t: datetime) -> dict[int, PersonLocation]:
    """Replay access events of the last 24 h before `t` through core.presence."""
    index = await load_presence_index(session)
    rows = await session.scalars(
        select(AccessEventRow)
        .where(AccessEventRow.ts < t, AccessEventRow.ts >= t - PRESENCE_LOOKBACK)
        .order_by(AccessEventRow.ts, AccessEventRow.id)
    )
    locations: dict[int, PersonLocation] = {}
    for row in rows:
        apply_access(locations, access_event(row), index)
    return locations


async def build_frames(
    session: AsyncSession,
    start: datetime,
    end: datetime,
    step_ms: int,
    initial_sensors: dict[int, SensorState],
) -> list[TickMessage]:
    params = {"step": step_ms / 1000, "from_ts": start, "to_ts": end}
    frames: dict[datetime, TickMessage] = {}

    def frame(bucket: datetime) -> TickMessage:
        if bucket not in frames:
            frames[bucket] = TickMessage(ts=to_epoch_ms(bucket), vehicles=[], sensors=[])
        return frames[bucket]

    for row in await session.execute(VEHICLE_BUCKETS, params):
        frame(row.bucket).vehicles.append(
            VehicleState(
                id=row.vehicle_id, x=row.x, y=row.y, floor=row.floor, heading=row.heading,
                speed=row.speed, energy_level=row.energy_level, status=row.status,
            )
        )  # fmt: skip

    # Like live ticks, a frame carries only sensors whose state changed.
    last = dict(initial_sensors)
    for row in await session.execute(SENSOR_BUCKETS, params):
        state = _sensor_state(row)
        if last.get(state.id) != state:
            frame(row.bucket).sensors.append(state)
            last[state.id] = state

    return [frames[b] for b in sorted(frames)]


async def incident_messages(
    session: AsyncSession, start: datetime, end: datetime
) -> list[IncidentMessage]:
    """Creations, acknowledgements and resolutions within [start, end)."""

    def within(column: Any) -> Any:
        return and_(column >= start, column < end)

    rows = await session.scalars(
        select(Incident).where(
            or_(
                within(Incident.started_at),
                within(Incident.acknowledged_at),
                within(Incident.resolved_at),
            )
        )
    )
    start_ms, end_ms = to_epoch_ms(start), to_epoch_ms(end)
    messages: list[IncidentMessage] = []
    for row in rows:
        dto = incident_to_dto(row)
        for t, action in (
            (dto.started_at, "created"),
            (dto.acknowledged_at, "updated"),
            (dto.resolved_at, "updated"),
        ):
            if t is not None and start_ms <= t < end_ms:
                messages.append(IncidentMessage(action=action, incident=incident_as_of(dto, t)))
    return messages


async def open_incidents_at(session: AsyncSession, t: datetime) -> list[IncidentDTO]:
    """Incidents open at `t`, as they were just before it."""
    rows = await session.scalars(
        select(Incident)
        .where(
            Incident.started_at < t,
            or_(Incident.resolved_at.is_(None), Incident.resolved_at >= t),
        )
        .order_by(Incident.started_at)
    )
    t_ms = to_epoch_ms(t) - 1
    return [incident_as_of(incident_to_dto(r), t_ms) for r in rows]


async def load_events(
    session: AsyncSession,
    start: datetime,
    end: datetime,
    types: Iterable[str] = EVENT_TYPES,
    limit: int | None = None,
    room_id: int | None = None,
) -> list[HistoryEvent]:
    """Events in [start, end) ascending by time; with `limit`, the latest ones."""
    types = set(types)
    events: list[HistoryEvent] = []
    if "access" in types:
        query = select(AccessEventRow).where(AccessEventRow.ts >= start, AccessEventRow.ts < end)
        if room_id is not None:
            query = query.where(AccessEventRow.room_id == room_id)
        if limit is not None:
            query = query.order_by(AccessEventRow.ts.desc()).limit(limit)
        events.extend(AccessMessage(event=access_event(r)) for r in await session.scalars(query))
    if "checkpoint" in types and room_id is None:
        query = select(CheckpointEventRow).where(
            CheckpointEventRow.ts >= start, CheckpointEventRow.ts < end
        )
        if limit is not None:
            query = query.order_by(CheckpointEventRow.ts.desc()).limit(limit)
        events.extend(
            CheckpointMessage(event=checkpoint_event(r)) for r in await session.scalars(query)
        )
    if "incident" in types and room_id is None:
        events.extend(await incident_messages(session, start, end))
    events.sort(key=event_ts)
    return events[-limit:] if limit is not None else events


async def history_chunk(
    session: AsyncSession, from_ms: int, to_ms: int, step_ms: int
) -> HistoryChunk:
    start, end = ms_to_dt(from_ms), ms_to_dt(to_ms)
    initial_sensors = await sensors_before(session, start)
    locations = await presence_at(session, start)
    open_incidents = await open_incidents_at(session, start)
    return HistoryChunk(
        from_=from_ms,
        to=to_ms,
        step=step_ms,
        initial=HistoryInitial(
            sensors=list(initial_sensors.values()),
            presence=build_presence_map(locations),
            incidents=open_incidents,
        ),
        frames=await build_frames(session, start, end, step_ms, initial_sensors),
        events=await load_events(session, start, end),
    )
