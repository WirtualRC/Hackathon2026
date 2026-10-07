"""CRUD schemas for reference data: XxxCreate, XxxUpdate (all fields optional), XxxRead."""

import copy
from datetime import time
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, create_model

from app.models.enums import (
    BuildingType,
    EnergyType,
    RoomType,
    SensorType,
    ShiftType,
    UserRole,
    VehicleType,
    ZoneType,
)
from app.schemas.base import ResponseModel
from app.schemas.scene import (
    EmployeeBriefDTO,
    Point,
    RoomDTO,
    SensorDTO,
    VehicleDTO,
    ZoneDTO,
)


def partial[M: BaseModel](model: type[M], name: str) -> type[BaseModel]:
    """Copy of `model` with every field optional (default None), constraints kept."""
    fields: dict[str, Any] = {}
    for field_name, info in model.model_fields.items():
        optional = copy.copy(info)
        optional.default = None
        optional.default_factory = None
        fields[field_name] = (info.annotation | None, optional)
    return create_model(name, **fields)


class ORMRead(ResponseModel):
    model_config = ConfigDict(from_attributes=True)


# ---------------------------------------------------------------- buildings


class BuildingCreate(BaseModel):
    code: str = Field(min_length=1, max_length=32)
    name: str = Field(min_length=1, max_length=200)
    type: BuildingType
    footprint: list[Point]
    floors: int = Field(1, ge=1, le=50)
    floor_height: float = Field(4.0, gt=0, le=50)
    color: str = Field("#5b7083", max_length=16)


BuildingUpdate = partial(BuildingCreate, "BuildingUpdate")


class BuildingRead(ORMRead, BuildingCreate):
    id: int


# ---------------------------------------------------------------- rooms


class RoomCreate(BaseModel):
    building_id: int
    floor: int = Field(ge=1)
    code: str = Field(min_length=1, max_length=32)
    name: str = Field(min_length=1, max_length=200)
    type: RoomType
    polygon: list[Point]
    capacity: int = Field(0, ge=0)
    access_level: int = Field(0, ge=0, le=2)


RoomUpdate = partial(RoomCreate, "RoomUpdate")
RoomRead = RoomDTO


# ---------------------------------------------------------------- zones


class ZoneCreate(BaseModel):
    code: str = Field(min_length=1, max_length=32)
    name: str = Field(min_length=1, max_length=200)
    type: ZoneType
    polygon: list[Point]
    floor: int = Field(0, ge=0)
    speed_limit: float | None = Field(None, gt=0)
    allowed_vehicle_types: list[VehicleType] = Field(default_factory=list)


ZoneUpdate = partial(ZoneCreate, "ZoneUpdate")
ZoneRead = ZoneDTO


# ---------------------------------------------------------------- vehicles


class VehicleCreate(BaseModel):
    code: str = Field(min_length=1, max_length=32)
    plate: str = Field(min_length=1, max_length=32)
    type: VehicleType
    name: str = Field(min_length=1, max_length=200)
    max_speed: float = Field(gt=0, le=200)
    energy_type: EnergyType
    home_zone_id: int | None = None


VehicleUpdate = partial(VehicleCreate, "VehicleUpdate")
VehicleRead = VehicleDTO


# ---------------------------------------------------------------- employees


class EmployeeCreate(BaseModel):
    full_name: str = Field(min_length=1, max_length=200)
    position: str = Field(max_length=200)
    department: str = Field(max_length=200)
    card_id: str = Field(min_length=1, max_length=32)
    access_group_id: int | None = None
    workplace_room_id: int | None = None
    shift: ShiftType


EmployeeUpdate = partial(EmployeeCreate, "EmployeeUpdate")


class EmployeeRead(ORMRead, EmployeeBriefDTO):
    card_id: str
    access_group_id: int | None
    workplace_room_id: int | None
    shift: ShiftType


# ---------------------------------------------------------------- access groups


class AccessGroupCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    allowed_room_ids: list[int] = Field(default_factory=list)
    allowed_building_ids: list[int] = Field(default_factory=list)
    # Local time in SIM_TZ; time_to < time_from means the window wraps past midnight.
    time_from: time = time(0, 0)
    time_to: time = time(23, 59)


AccessGroupUpdate = partial(AccessGroupCreate, "AccessGroupUpdate")


class AccessGroupRead(ORMRead, AccessGroupCreate):
    id: int


# ---------------------------------------------------------------- sensors


class SensorCreate(BaseModel):
    code: str = Field(min_length=1, max_length=32)
    type: SensorType
    name: str = Field(min_length=1, max_length=200)
    building_id: int | None = None
    room_id: int | None = None
    x: float
    y: float
    floor: int = Field(0, ge=0)
    config: dict[str, Any] = Field(default_factory=dict)


SensorUpdate = partial(SensorCreate, "SensorUpdate")
SensorRead = SensorDTO


# ---------------------------------------------------------------- users


class UserCreate(BaseModel):
    login: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=4, max_length=128)
    role: UserRole
    full_name: str = Field(min_length=1, max_length=200)
    is_active: bool = True


UserUpdate = partial(UserCreate, "UserUpdate")


class UserRead(ORMRead):
    """Never exposes the password or its hash."""

    id: int
    login: str
    role: UserRole
    full_name: str
    is_active: bool
