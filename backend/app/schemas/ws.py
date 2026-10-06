"""WebSocket contract (PLAN.md §3.6).

Mirror: frontend/src/api/wsTypes.ts — change both in one commit.
All timestamps are epoch milliseconds (int).
"""

from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, TypeAdapter

from app.models.enums import (
    AccessDirection,
    IncidentSeverity,
    IncidentStatus,
    IncidentType,
    SensorStatus,
    VehicleStatus,
)

ConfigEntity = Literal[
    "building", "room", "zone", "vehicle", "employee", "access_group", "sensor", "user"
]
IncidentAction = Literal["created", "updated"]

# Presence map key for people on the site but outside any building.
OUTDOOR_KEY = "outdoor"


class VehicleState(BaseModel):
    id: int
    x: float
    y: float
    floor: int
    heading: float
    speed: float
    energy_level: float
    status: VehicleStatus


class SensorState(BaseModel):
    id: int
    value: float | None
    payload: dict[str, Any] = Field(default_factory=dict)
    status: SensorStatus


class AccessEvent(BaseModel):
    ts: int
    employee_id: int
    card_id: str
    sensor_id: int
    room_id: int | None
    building_id: int
    direction: AccessDirection
    granted: bool


class CheckpointEvent(BaseModel):
    ts: int
    sensor_id: int
    plate: str
    vehicle_id: int | None
    direction: AccessDirection
    recognized: bool
    allowed: bool


class IncidentComment(BaseModel):
    user_id: int
    user_name: str
    ts: int
    text: str


class IncidentDTO(BaseModel):
    id: int
    type: IncidentType
    severity: IncidentSeverity
    status: IncidentStatus
    started_at: int
    acknowledged_at: int | None = None
    resolved_at: int | None = None
    dedup_key: str
    building_id: int | None = None
    room_id: int | None = None
    x: float | None = None
    y: float | None = None
    floor: int | None = None
    vehicle_id: int | None = None
    employee_id: int | None = None
    sensor_id: int | None = None
    title: str
    details: dict[str, Any] = Field(default_factory=dict)
    assignee_user_id: int | None = None
    comments: list[IncidentComment] = Field(default_factory=list)


class SnapshotMessage(BaseModel):
    type: Literal["snapshot"] = "snapshot"
    ts: int
    vehicles: list[VehicleState]
    sensors: list[SensorState]
    # Keys are str(room_id) plus OUTDOOR_KEY; values are employee ids.
    presence: dict[str, list[int]]
    incidents: list[IncidentDTO]


class TickMessage(BaseModel):
    type: Literal["tick"] = "tick"
    ts: int
    vehicles: list[VehicleState]
    # Only sensors whose state changed since the previous tick.
    sensors: list[SensorState]


class AccessMessage(BaseModel):
    type: Literal["access"] = "access"
    event: AccessEvent


class CheckpointMessage(BaseModel):
    type: Literal["checkpoint"] = "checkpoint"
    event: CheckpointEvent


class IncidentMessage(BaseModel):
    type: Literal["incident"] = "incident"
    action: IncidentAction
    incident: IncidentDTO


class ConfigChangedMessage(BaseModel):
    type: Literal["config_changed"] = "config_changed"
    entity: ConfigEntity


WsMessage = Annotated[
    SnapshotMessage
    | TickMessage
    | AccessMessage
    | CheckpointMessage
    | IncidentMessage
    | ConfigChangedMessage,
    Field(discriminator="type"),
]

ws_message_adapter: TypeAdapter[WsMessage] = TypeAdapter(WsMessage)
