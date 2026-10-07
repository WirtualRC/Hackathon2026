"""CRUD routers for all reference entities (PLAN.md 3.7)."""

from typing import Any

from fastapi import APIRouter

from app.api.crud import make_crud_router
from app.core.security import hash_password
from app.models import AccessGroup, Building, Employee, Room, Sensor, User, Vehicle, Zone
from app.schemas import reference as s
from app.services import geometry_validation as geo


def hash_user_password(data: dict[str, Any]) -> dict[str, Any]:
    password = data.pop("password", None)
    if password is not None:
        data["password_hash"] = hash_password(password)
    return data


router = APIRouter()

for sub in (
    make_crud_router(
        model=Building, read=s.BuildingRead, create=s.BuildingCreate, update=s.BuildingUpdate,
        entity="building", prefix="/buildings", tag="buildings", validate=geo.validate_building,
    ),
    make_crud_router(
        model=Room, read=s.RoomRead, create=s.RoomCreate, update=s.RoomUpdate,
        entity="room", prefix="/rooms", tag="rooms", validate=geo.validate_room,
    ),
    make_crud_router(
        model=Zone, read=s.ZoneRead, create=s.ZoneCreate, update=s.ZoneUpdate,
        entity="zone", prefix="/zones", tag="zones", validate=geo.validate_zone,
    ),
    make_crud_router(
        model=Vehicle, read=s.VehicleRead, create=s.VehicleCreate, update=s.VehicleUpdate,
        entity="vehicle", prefix="/vehicles", tag="vehicles",
    ),
    make_crud_router(
        model=Employee, read=s.EmployeeRead, create=s.EmployeeCreate, update=s.EmployeeUpdate,
        entity="employee", prefix="/employees", tag="employees",
    ),
    make_crud_router(
        model=AccessGroup, read=s.AccessGroupRead, create=s.AccessGroupCreate,
        update=s.AccessGroupUpdate, entity="access_group", prefix="/access-groups",
        tag="access-groups",
    ),
    make_crud_router(
        model=Sensor, read=s.SensorRead, create=s.SensorCreate, update=s.SensorUpdate,
        entity="sensor", prefix="/sensors", tag="sensors", validate=geo.validate_sensor,
    ),
    make_crud_router(
        model=User, read=s.UserRead, create=s.UserCreate, update=s.UserUpdate,
        entity="user", prefix="/users", tag="users", prepare=hash_user_password,
    ),
):  # fmt: skip
    router.include_router(sub)
