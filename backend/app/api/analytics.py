from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, status

from app.api.deps import SessionDep
from app.config import get_settings
from app.models import Sensor
from app.schemas.analytics import (
    BUCKET_SECONDS,
    Bucket,
    BuildingSeries,
    EnergyDTO,
    IncidentStats,
    SensorSeries,
    SummaryDTO,
    VehicleUsage,
)
from app.services import analytics as svc

router = APIRouter(prefix="/analytics", tags=["analytics"])

From = Annotated[datetime, Query(alias="from", description="ISO 8601, inclusive")]
To = Annotated[datetime, Query(description="ISO 8601, exclusive")]
BucketQ = Annotated[Bucket, Query()]


def _range(start: datetime, end: datetime, bucket: Bucket = "1h") -> int:
    if start.tzinfo is None or end.tzinfo is None:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "Укажите время с часовым поясом (ISO 8601)"
        )
    bucket_s = BUCKET_SECONDS[bucket]
    if (error := svc.check_range(start, end, bucket_s)) is not None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, error)
    return bucket_s


@router.get("/summary")
async def summary(session: SessionDep, start: From, to: To, bucket: BucketQ = "5m") -> SummaryDTO:
    bucket_s = _range(start, to, bucket)
    return await svc.summary(session, start, to, bucket_s, get_settings().SIM_TZ)


@router.get("/vehicles")
async def vehicles(session: SessionDep, start: From, to: To) -> list[VehicleUsage]:
    _range(start, to)
    return await svc.vehicle_usage(session, start, to)


@router.get("/storage")
async def storage(
    session: SessionDep, start: From, to: To, bucket: BucketQ = "5m"
) -> list[BuildingSeries]:
    return await svc.storage_series(session, start, to, _range(start, to, bucket))


@router.get("/occupancy")
async def occupancy(
    session: SessionDep, start: From, to: To, bucket: BucketQ = "5m"
) -> list[BuildingSeries]:
    return await svc.occupancy(session, start, to, _range(start, to, bucket))


@router.get("/energy")
async def energy(session: SessionDep, start: From, to: To, bucket: BucketQ = "5m") -> EnergyDTO:
    return await svc.energy(session, start, to, _range(start, to, bucket))


@router.get("/incidents")
async def incidents(session: SessionDep, start: From, to: To) -> IncidentStats:
    _range(start, to)
    return await svc.incident_stats(session, start, to, get_settings().SIM_TZ)


@router.get("/sensor/{sensor_id}")
async def sensor(
    sensor_id: int, session: SessionDep, start: From, to: To, bucket: BucketQ = "1m"
) -> SensorSeries:
    bucket_s = _range(start, to, bucket)
    if await session.get(Sensor, sensor_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Датчик не найден")
    return await svc.sensor_series(session, sensor_id, start, to, bucket_s)
