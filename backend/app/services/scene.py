from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import Building, Employee, Sensor, SiteConfig, Vehicle, Zone
from app.models.site_config import ROADS_KEY, SITE_KEY
from app.schemas.scene import (
    BuildingDTO,
    EmployeeBriefDTO,
    RoadsDTO,
    SceneDTO,
    SensorDTO,
    SiteDTO,
    VehicleDTO,
    ZoneDTO,
)

DEFAULT_SITE = {"name": "", "width": 600, "height": 400}


async def get_site_config(session: AsyncSession, key: str) -> Any | None:
    row = await session.get(SiteConfig, key)
    return row.value if row is not None else None


async def load_site(session: AsyncSession) -> SiteDTO:
    return SiteDTO.model_validate(await get_site_config(session, SITE_KEY) or DEFAULT_SITE)


async def load_roads(session: AsyncSession) -> RoadsDTO:
    return RoadsDTO.model_validate(await get_site_config(session, ROADS_KEY) or {})


async def load_scene(session: AsyncSession) -> SceneDTO:
    # One query per table (asyncpg runs queries on a connection one at a time anyway).
    buildings = await session.scalars(
        select(Building).options(selectinload(Building.rooms)).order_by(Building.id)
    )
    zones = await session.scalars(select(Zone).order_by(Zone.id))
    sensors = await session.scalars(select(Sensor).order_by(Sensor.id))
    vehicles = await session.scalars(select(Vehicle).order_by(Vehicle.id))
    employees = await session.scalars(select(Employee).order_by(Employee.id))
    return SceneDTO(
        site=await load_site(session),
        buildings=[BuildingDTO.model_validate(b) for b in buildings],
        zones=[ZoneDTO.model_validate(z) for z in zones],
        roads=await load_roads(session),
        sensors=[SensorDTO.model_validate(s) for s in sensors],
        vehicles=[VehicleDTO.model_validate(v) for v in vehicles],
        employees=[EmployeeBriefDTO.model_validate(e) for e in employees],
    )
