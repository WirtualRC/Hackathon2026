"""Aggregates for the analytics page. Sensor readings are stored only on change, so
per-bucket values carry the last known value forward (LOCF)."""

from collections import Counter, defaultdict
from datetime import UTC, datetime, timedelta
from statistics import mean
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.presence import InRoom, Outdoor, apply_access
from app.models import AccessEventRow, Building, Incident, Room, Sensor, Vehicle
from app.models.enums import SensorType, VehicleStatus
from app.schemas.analytics import (
    BuildingSeries,
    EnergyDTO,
    IncidentStats,
    Point,
    SensorPoint,
    SensorSeries,
    SummaryDTO,
    VehicleUsage,
)
from app.services.history import access_event, presence_at
from app.services.world_index import load_presence_index

# A gap longer than this between two positions of a vehicle is not counted (off the site).
MAX_SAMPLE_GAP_S = 60.0


def bucket_starts(start: datetime, end: datetime, bucket_s: int) -> list[datetime]:
    """Bucket starts covering [start, end), aligned like time_bucket (epoch multiples)."""
    first = int(start.timestamp()) // bucket_s * bucket_s
    return [
        datetime.fromtimestamp(t, UTC) for t in range(first, int(end.timestamp()), bucket_s)
    ] or [datetime.fromtimestamp(first, UTC)]


SENSOR_BUCKETS = text("""
    SELECT time_bucket(make_interval(secs => :bucket), ts) AS bucket, sensor_id,
           avg(value) AS avg, min(value) AS min, max(value) AS max
    FROM sensor_readings
    WHERE sensor_id = ANY(:ids) AND ts >= :start AND ts < :end AND value IS NOT NULL
    GROUP BY bucket, sensor_id
""")

SENSORS_LAST_BEFORE = text("""
    SELECT DISTINCT ON (sensor_id) sensor_id, value
    FROM sensor_readings
    WHERE sensor_id = ANY(:ids) AND ts < :start AND value IS NOT NULL
    ORDER BY sensor_id, ts DESC
""")


async def sensor_buckets(
    session: AsyncSession, sensor_ids: list[int], start: datetime, end: datetime, bucket_s: int
) -> tuple[list[datetime], dict[int, list[tuple[float | None, float | None, float | None]]]]:
    """Per sensor: (avg, min, max) per bucket; empty buckets repeat the last value."""
    buckets = bucket_starts(start, end, bucket_s)
    if not sensor_ids:
        return buckets, {}
    params = {"ids": sensor_ids, "start": start, "end": end, "bucket": float(bucket_s)}
    found: dict[tuple[int, datetime], Any] = {
        (r.sensor_id, r.bucket): r for r in await session.execute(SENSOR_BUCKETS, params)
    }
    last = {r.sensor_id: r.value for r in await session.execute(SENSORS_LAST_BEFORE, params)}
    result: dict[int, list[tuple[float | None, float | None, float | None]]] = {}
    for sid in sensor_ids:
        prev: float | None = last.get(sid)
        values = []
        for b in buckets:
            row = found.get((sid, b))
            if row is not None:
                values.append((row.avg, row.min, row.max))
                prev = row.avg
            else:
                values.append((prev, prev, prev))
        result[sid] = values
    return buckets, result


async def _buildings(session: AsyncSession) -> dict[int, Building]:
    return {b.id: b for b in await session.scalars(select(Building).order_by(Building.id))}


async def _sensors_of_type(session: AsyncSession, type_: SensorType) -> list[Sensor]:
    query = select(Sensor).where(Sensor.type == type_).order_by(Sensor.id)
    return list(await session.scalars(query))


async def building_sensor_series(
    session: AsyncSession,
    type_: SensorType,
    start: datetime,
    end: datetime,
    bucket_s: int,
    combine: str,
) -> list[BuildingSeries]:
    """Per building: average (`combine="avg"`) or sum of its sensors' bucket averages."""
    sensors = [s for s in await _sensors_of_type(session, type_) if s.building_id is not None]
    buildings = await _buildings(session)
    ids = [s.id for s in sensors]
    buckets, per_sensor = await sensor_buckets(session, ids, start, end, bucket_s)
    by_building: defaultdict[int, list[int]] = defaultdict(list)
    for s in sensors:
        by_building[s.building_id].append(s.id)  # type: ignore[index]
    series = []
    for bid, sids in sorted(by_building.items()):
        points = []
        for i, b in enumerate(buckets):
            known = [per_sensor[sid][i][0] for sid in sids if per_sensor[sid][i][0] is not None]
            value = (mean(known) if combine == "avg" else sum(known)) if known else None
            points.append(Point(ts=b, value=round(value, 2) if value is not None else None))
        building = buildings[bid]
        series.append(
            BuildingSeries(building_id=bid, code=building.code, name=building.name, points=points)
        )
    return series


async def storage_series(
    session: AsyncSession, start: datetime, end: datetime, bucket_s: int
) -> list[BuildingSeries]:
    return await building_sensor_series(
        session, SensorType.STORAGE_FILL, start, end, bucket_s, "avg"
    )


async def energy(session: AsyncSession, start: datetime, end: datetime, bucket_s: int) -> EnergyDTO:
    series = await building_sensor_series(
        session, SensorType.ENERGY_METER, start, end, bucket_s, "sum"
    )
    hours = bucket_s / 3600
    totals = {
        s.code: round(sum(p.value for p in s.points if p.value is not None) * hours, 2)
        for s in series
    }
    return EnergyDTO(series=series, total_kwh=totals)


VEHICLE_TIME = text("""
    WITH samples AS (
        SELECT vehicle_id, status, speed,
               EXTRACT(EPOCH FROM lead(ts) OVER w - ts) AS dt
        FROM vehicle_positions
        WHERE ts >= :start AND ts < :end
        WINDOW w AS (PARTITION BY vehicle_id ORDER BY ts)
    )
    SELECT vehicle_id, status, sum(dt) AS seconds, sum(speed / 3.6 * dt) AS meters
    FROM samples
    WHERE dt IS NOT NULL AND dt <= :max_gap
    GROUP BY vehicle_id, status
""")


async def vehicle_usage(
    session: AsyncSession, start: datetime, end: datetime
) -> list[VehicleUsage]:
    """Seconds per status and mileage (Σ speed/3.6 × Δt) between consecutive positions."""
    stats: defaultdict[int, dict[str, float]] = defaultdict(lambda: defaultdict(float))
    rows = await session.execute(
        VEHICLE_TIME, {"start": start, "end": end, "max_gap": MAX_SAMPLE_GAP_S}
    )
    for row in rows:
        stats[row.vehicle_id][row.status] += float(row.seconds)
        stats[row.vehicle_id]["meters"] += float(row.meters)
    result = []
    for v in await session.scalars(select(Vehicle).order_by(Vehicle.id)):
        s = stats.get(v.id, {})
        moving = s.get(VehicleStatus.MOVING, 0.0)
        idle = s.get(VehicleStatus.IDLE, 0.0)
        loading = s.get(VehicleStatus.LOADING, 0.0)
        observed = moving + idle + loading
        result.append(
            VehicleUsage(
                vehicle_id=v.id,
                code=v.code,
                type=v.type,
                name=v.name,
                moving_s=round(moving, 1),
                idle_s=round(idle, 1),
                loading_s=round(loading, 1),
                mileage_km=round(s.get("meters", 0.0) / 1000, 3),
                utilization_pct=round((moving + loading) / observed * 100, 1) if observed else 0.0,
            )
        )
    return result


async def occupancy(
    session: AsyncSession, start: datetime, end: datetime, bucket_s: int
) -> list[BuildingSeries]:
    """People per building (and outdoors) at each bucket start, replaying core.presence."""
    buckets = bucket_starts(start, end, bucket_s)
    index = await load_presence_index(session)
    rooms = await session.execute(select(Room.id, Room.building_id))
    room_building = {room_id: building_id for room_id, building_id in rooms}
    locations = await presence_at(session, buckets[0])
    events = await session.scalars(
        select(AccessEventRow)
        .where(AccessEventRow.ts >= buckets[0], AccessEventRow.ts < end)
        .order_by(AccessEventRow.ts, AccessEventRow.id)
    )
    samples: list[Counter[int | None]] = []
    pending = iter(events)
    nxt = next(pending, None)
    for b in buckets:
        while nxt is not None and nxt.ts < b:
            apply_access(locations, access_event(nxt), index)
            nxt = next(pending, None)
        counts: Counter[int | None] = Counter()
        for loc in locations.values():
            match loc:
                case Outdoor():
                    counts[None] += 1
                case InRoom(room_id):
                    counts[room_building.get(room_id)] += 1
        samples.append(counts)

    buildings = await _buildings(session)
    series = [
        BuildingSeries(
            building_id=None,
            code="outdoor",
            name="Территория",
            points=[Point(ts=b, value=c[None]) for b, c in zip(buckets, samples, strict=True)],
        )
    ]
    for bid, building in buildings.items():
        points = [Point(ts=b, value=c[bid]) for b, c in zip(buckets, samples, strict=True)]
        series.append(
            BuildingSeries(building_id=bid, code=building.code, name=building.name, points=points)
        )
    return series


async def incident_stats(
    session: AsyncSession, start: datetime, end: datetime, tz: str
) -> IncidentStats:
    rows = list(
        await session.scalars(
            select(Incident).where(Incident.started_at >= start, Incident.started_at < end)
        )
    )
    zone = ZoneInfo(tz)
    by_hour = [0] * 24
    for r in rows:
        by_hour[r.started_at.astimezone(zone).hour] += 1
    ack = [(r.acknowledged_at - r.started_at).total_seconds() for r in rows if r.acknowledged_at]
    res = [(r.resolved_at - r.started_at).total_seconds() for r in rows if r.resolved_at]
    return IncidentStats(
        total=len(rows),
        by_type=Counter(r.type for r in rows),
        by_severity=Counter(r.severity for r in rows),
        by_hour=by_hour,
        avg_ack_seconds=round(mean(ack), 1) if ack else None,
        avg_resolve_seconds=round(mean(res), 1) if res else None,
    )


async def peak_people(session: AsyncSession, start: datetime, end: datetime) -> int:
    """Exact maximum of people on the site, checked after every access event."""
    index = await load_presence_index(session)
    locations = await presence_at(session, start)

    def on_site() -> int:
        return sum(isinstance(loc, Outdoor | InRoom) for loc in locations.values())

    peak = on_site()
    events = await session.scalars(
        select(AccessEventRow)
        .where(AccessEventRow.ts >= start, AccessEventRow.ts < end, AccessEventRow.granted)
        .order_by(AccessEventRow.ts, AccessEventRow.id)
    )
    for row in events:
        apply_access(locations, access_event(row), index)
        peak = max(peak, on_site())
    return peak


async def summary(
    session: AsyncSession, start: datetime, end: datetime, bucket_s: int, tz: str
) -> SummaryDTO:
    incidents = await incident_stats(session, start, end, tz)
    vehicles = await vehicle_usage(session, start, end)
    storage = await storage_series(session, start, end, bucket_s)
    fills = [p.value for s in storage for p in s.points if p.value is not None]
    power = await energy(session, start, end, bucket_s)
    return SummaryDTO(
        from_=start,
        to=end,
        incidents_total=incidents.total,
        incidents_by_severity=incidents.by_severity,
        mileage_km=round(sum(v.mileage_km for v in vehicles), 2),
        avg_storage_fill=round(mean(fills), 1) if fills else None,
        energy_kwh=round(sum(power.total_kwh.values()), 2),
        peak_people_on_site=await peak_people(session, start, end),
    )


async def sensor_series(
    session: AsyncSession, sensor_id: int, start: datetime, end: datetime, bucket_s: int
) -> SensorSeries:
    buckets, per_sensor = await sensor_buckets(session, [sensor_id], start, end, bucket_s)

    def r(v: float | None) -> float | None:
        return round(v, 3) if v is not None else None

    points = [
        SensorPoint(ts=b, avg=r(avg), min=r(lo), max=r(hi))
        for b, (avg, lo, hi) in zip(buckets, per_sensor[sensor_id], strict=True)
    ]
    return SensorSeries(sensor_id=sensor_id, points=points)


MAX_BUCKETS = 2000


def check_range(start: datetime, end: datetime, bucket_s: int) -> str | None:
    if end <= start:
        return "`to` должен быть больше `from`"
    if (end - start) / timedelta(seconds=bucket_s) > MAX_BUCKETS:
        return "Слишком много точек: увеличьте bucket или сократите период"
    return None
