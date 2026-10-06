from app.core.bus import ACCESS, INCIDENT, TICK, EventBus
from app.core.presence import PresenceIndex
from app.core.state import LiveState
from app.models.enums import (
    AccessDirection,
    AccessReaderRole,
    IncidentSeverity,
    IncidentStatus,
    IncidentType,
    SensorStatus,
    VehicleStatus,
)
from app.schemas.ws import (
    AccessEvent,
    AccessMessage,
    IncidentDTO,
    IncidentMessage,
    SensorState,
    TickMessage,
    VehicleState,
)

TURNSTILE_READER = 1
ENTRANCE_READER = 2
ROOM_READER = 3
BUILDING = 1
CORRIDOR = 100
OFFICE = 101

INDEX = PresenceIndex(
    reader_roles={
        TURNSTILE_READER: AccessReaderRole.TURNSTILE,
        ENTRANCE_READER: AccessReaderRole.BUILDING_ENTRANCE,
        ROOM_READER: AccessReaderRole.ROOM,
    },
    room_floors={CORRIDOR: 1, OFFICE: 1},
    corridors={(BUILDING, 1): CORRIDOR},
)


def vehicle(vid: int, x: float) -> VehicleState:
    return VehicleState(
        id=vid,
        x=x,
        y=0,
        floor=0,
        heading=0,
        speed=10,
        energy_level=80,
        status=VehicleStatus.MOVING,
    )


def sensor(sid: int, value: float, status: SensorStatus = SensorStatus.OK) -> SensorState:
    return SensorState(id=sid, value=value, status=status)


def access(
    employee_id: int, reader: int, direction: AccessDirection, room_id: int | None = None
) -> AccessMessage:
    return AccessMessage(
        event=AccessEvent(
            ts=0,
            employee_id=employee_id,
            card_id=f"C-{employee_id}",
            sensor_id=reader,
            room_id=room_id,
            building_id=BUILDING,
            direction=direction,
            granted=True,
        )
    )


def incident(iid: int, status: IncidentStatus) -> IncidentMessage:
    return IncidentMessage(
        action="created" if status == IncidentStatus.NEW else "updated",
        incident=IncidentDTO(
            id=iid,
            type=IncidentType.SMOKE_DETECTED,
            severity=IncidentSeverity.CRITICAL,
            status=status,
            started_at=1000,
            dedup_key=f"smoke_detected:sensor:{iid}",
            title="Дым на складе",
        ),
    )


def test_snapshot_after_ticks_access_and_incidents() -> None:
    state = LiveState()
    state.set_world_index(INDEX)
    IN, OUT = AccessDirection.IN, AccessDirection.OUT

    state.apply_tick(
        TickMessage(ts=1000, vehicles=[vehicle(1, 0), vehicle(2, 5)], sensors=[sensor(10, 1)])
    )
    state.apply_tick(TickMessage(ts=2000, vehicles=[vehicle(1, 3)], sensors=[sensor(11, 2)]))

    # Employee 7 walks into the office; employee 8 stays outdoors; employee 9 leaves the site.
    for msg in [
        access(7, TURNSTILE_READER, IN),
        access(7, ENTRANCE_READER, IN),
        access(7, ROOM_READER, IN, OFFICE),
        access(8, TURNSTILE_READER, IN),
        access(9, TURNSTILE_READER, IN),
        access(9, TURNSTILE_READER, OUT),
    ]:
        state.apply_access(msg)

    state.apply_incident(incident(1, IncidentStatus.NEW))
    state.apply_incident(incident(2, IncidentStatus.NEW))
    state.apply_incident(incident(2, IncidentStatus.RESOLVED))

    snap = state.snapshot()
    assert snap.type == "snapshot"
    assert snap.ts == 2000
    # Vehicles are replaced wholesale, sensors are merged.
    assert [(v.id, v.x) for v in snap.vehicles] == [(1, 3)]
    assert sorted(s.id for s in snap.sensors) == [10, 11]
    assert snap.presence == {"outdoor": [8], str(OFFICE): [7]}
    assert [i.id for i in snap.incidents] == [1]


def test_room_out_returns_to_corridor() -> None:
    state = LiveState()
    state.set_world_index(INDEX)
    state.apply_access(access(7, ROOM_READER, AccessDirection.IN, OFFICE))
    state.apply_access(access(7, ROOM_READER, AccessDirection.OUT, OFFICE))
    assert state.presence() == {"outdoor": [], str(CORRIDOR): [7]}


def test_access_without_world_index_is_ignored() -> None:
    state = LiveState()
    state.apply_access(access(7, TURNSTILE_READER, AccessDirection.IN))
    assert state.locations == {}


def test_snapshot_before_first_tick() -> None:
    snap = LiveState().snapshot()
    assert snap.vehicles == [] and snap.sensors == [] and snap.incidents == []
    assert snap.presence == {"outdoor": []}


def test_attach_updates_state_synchronously_on_publish() -> None:
    bus = EventBus()
    state = LiveState()
    state.set_world_index(INDEX)
    state.attach(bus)

    bus.publish(TICK, TickMessage(ts=5000, vehicles=[vehicle(1, 1)], sensors=[]))
    bus.publish(ACCESS, access(7, TURNSTILE_READER, AccessDirection.IN))
    bus.publish(INCIDENT, incident(3, IncidentStatus.NEW))

    assert state.last_tick_ts == 5000
    assert state.presence()["outdoor"] == [7]
    assert list(state.open_incidents) == [3]
