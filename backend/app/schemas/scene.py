"""GET /api/scene: everything the 3D scene needs in one response.

Mirrored by frontend/src/api/sceneTypes.ts until the frontend switches to generated.ts.
"""

from typing import Any, Literal

from pydantic import ConfigDict, Field

from app.models.enums import BuildingType, EnergyType, RoomType, SensorType, VehicleType, ZoneType
from app.schemas.base import ResponseModel

# [x, y] in metres, x east, y north.
Point = tuple[float, float]

RoadNodeKind = Literal["junction", "gate_outside", "gate", "dock", "parking", "charger", "entrance"]


class ORMModel(ResponseModel):
    model_config = ConfigDict(from_attributes=True)


class SiteDTO(ResponseModel):
    name: str
    width: float
    height: float


class RoomDTO(ORMModel):
    id: int
    building_id: int
    floor: int
    code: str
    name: str
    type: RoomType
    polygon: list[Point]
    capacity: int
    access_level: int


class BuildingDTO(ORMModel):
    id: int
    code: str
    name: str
    type: BuildingType
    footprint: list[Point]
    floors: int
    floor_height: float
    color: str
    rooms: list[RoomDTO]


class ZoneDTO(ORMModel):
    id: int
    code: str
    name: str
    type: ZoneType
    polygon: list[Point]
    floor: int
    speed_limit: float | None
    allowed_vehicle_types: list[VehicleType]


class RoadNodeDTO(ResponseModel):
    id: str
    x: float
    y: float
    kind: RoadNodeKind
    # dock -> room code, parking -> zone code, entrance / gate / charger -> building code
    ref: str | None = None


class RoadsDTO(ResponseModel):
    nodes: list[RoadNodeDTO] = Field(default_factory=list)
    edges: list[tuple[str, str]] = Field(default_factory=list)


class SensorDTO(ORMModel):
    id: int
    code: str
    type: SensorType
    name: str
    building_id: int | None
    room_id: int | None
    x: float
    y: float
    floor: int
    config: dict[str, Any]


class VehicleDTO(ORMModel):
    id: int
    code: str
    plate: str
    type: VehicleType
    name: str
    max_speed: float
    energy_type: EnergyType
    home_zone_id: int | None


class EmployeeBriefDTO(ORMModel):
    id: int
    full_name: str
    position: str
    department: str


class SceneDTO(ResponseModel):
    site: SiteDTO
    buildings: list[BuildingDTO]
    zones: list[ZoneDTO]
    roads: RoadsDTO
    sensors: list[SensorDTO]
    vehicles: list[VehicleDTO]
    employees: list[EmployeeBriefDTO]
