"""GET /api/history/*: replayable chunks in the live WebSocket format.

Mirrored by frontend/src/api/historyTypes.ts until the frontend switches to generated.ts.
"""

from typing import Annotated

from pydantic import ConfigDict, Field

from app.schemas.base import ResponseModel
from app.schemas.ws import (
    AccessMessage,
    CheckpointMessage,
    IncidentDTO,
    IncidentMessage,
    SensorState,
    TickMessage,
)

HistoryEvent = Annotated[
    AccessMessage | CheckpointMessage | IncidentMessage, Field(discriminator="type")
]


class HistoryInitial(ResponseModel):
    # Last state before `from` of every sensor that reported within the hour before it.
    sensors: list[SensorState]
    presence: dict[str, list[int]]
    # Incidents open at `from`, as they were at that moment.
    incidents: list[IncidentDTO]


class HistoryChunk(ResponseModel):
    model_config = ConfigDict(populate_by_name=True, serialize_by_alias=True)

    from_: int = Field(alias="from")
    to: int
    step: int
    initial: HistoryInitial
    # Same shape as live ticks: all vehicles, changed sensors only. Ascending by ts.
    frames: list[TickMessage]
    # Ascending by time.
    events: list[HistoryEvent]
