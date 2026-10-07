"""GET /api/analytics/*. Times are ISO 8601 (REST convention)."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import IncidentSeverity, IncidentType, VehicleType

Bucket = Literal["1m", "5m", "15m", "1h"]
BUCKET_SECONDS: dict[str, int] = {"1m": 60, "5m": 300, "15m": 900, "1h": 3600}


class Point(BaseModel):
    ts: datetime  # bucket start
    value: float | None  # None before the first known value


class BuildingSeries(BaseModel):
    building_id: int | None  # None = outdoors (occupancy)
    code: str
    name: str
    points: list[Point]


class SummaryDTO(BaseModel):
    model_config = ConfigDict(populate_by_name=True, serialize_by_alias=True)

    from_: datetime = Field(alias="from")
    to: datetime
    incidents_total: int
    incidents_by_severity: dict[IncidentSeverity, int]
    mileage_km: float
    avg_storage_fill: float | None  # %
    energy_kwh: float
    peak_people_on_site: int


class VehicleUsage(BaseModel):
    vehicle_id: int
    code: str
    type: VehicleType
    name: str
    moving_s: float
    idle_s: float
    loading_s: float
    mileage_km: float
    utilization_pct: float  # (moving + loading) / observed time


class EnergyDTO(BaseModel):
    series: list[BuildingSeries]  # average kW per bucket
    total_kwh: dict[str, float]  # building code -> kWh over the period


class IncidentStats(BaseModel):
    total: int
    by_type: dict[IncidentType, int]
    by_severity: dict[IncidentSeverity, int]
    by_hour: list[int]  # 24 counters, local hour of started_at (SIM_TZ)
    avg_ack_seconds: float | None
    avg_resolve_seconds: float | None


class SensorPoint(BaseModel):
    ts: datetime
    avg: float | None
    min: float | None
    max: float | None


class SensorSeries(BaseModel):
    sensor_id: int
    points: list[SensorPoint]
