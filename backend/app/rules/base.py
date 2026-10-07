"""What a rule returns and what a rule looks like."""

from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any

from app.models.enums import IncidentSeverity, IncidentType
from app.schemas.ws import AccessEvent, CheckpointEvent, TickMessage

if TYPE_CHECKING:
    from app.rules.context import RuleContext

SEVERITY_RANK = {
    IncidentSeverity.INFO: 0,
    IncidentSeverity.WARNING: 1,
    IncidentSeverity.CRITICAL: 2,
}


@dataclass(frozen=True, slots=True)
class Location:
    building_id: int | None = None
    room_id: int | None = None
    x: float | None = None
    y: float | None = None
    floor: int | None = None


@dataclass(frozen=True, slots=True)
class Refs:
    vehicle_id: int | None = None
    employee_id: int | None = None
    sensor_id: int | None = None


@dataclass(slots=True)
class Finding:
    """A rule's verdict about one object. `active=False`: the condition is over."""

    type: IncidentType
    severity: IncidentSeverity
    dedup_key: str
    title: str
    active: bool = True
    location: Location = field(default_factory=Location)
    refs: Refs = field(default_factory=Refs)
    details: dict[str, Any] = field(default_factory=dict)
    # Event-like findings: count occurrences in details[increment]; never throttled.
    increment: str | None = None


def dedup_key(type_: IncidentType, kind: str, object_id: int | str) -> str:
    """At most one open incident per key: `type:entity_kind:entity_id`."""
    return f"{type_}:{kind}:{object_id}"


class Rule:
    """Rules are pure: they read the message and the context and return findings."""

    def on_tick(self, ctx: "RuleContext", msg: TickMessage) -> list[Finding]:
        return []

    def on_access(self, ctx: "RuleContext", event: AccessEvent) -> list[Finding]:
        return []

    def on_checkpoint(self, ctx: "RuleContext", event: CheckpointEvent) -> list[Finding]:
        return []
