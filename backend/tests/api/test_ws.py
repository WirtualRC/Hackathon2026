import asyncio

from fastapi.testclient import TestClient

from app.api.ws import ConnectionHub
from app.core.bus import ACCESS, TICK, get_bus
from app.core.security import create_access_token
from app.main import app
from app.models.enums import AccessDirection, UserRole, VehicleStatus
from app.schemas.ws import AccessEvent, AccessMessage, TickMessage, VehicleState

LIVE_URL = f"/ws/live?token={create_access_token(1, UserRole.DISPATCHER)}"


def make_tick(ts: int) -> TickMessage:
    vehicle = VehicleState(
        id=7, x=1, y=2, floor=0, heading=0, speed=10, energy_level=50, status=VehicleStatus.MOVING
    )
    return TickMessage(ts=ts, vehicles=[vehicle], sensors=[])


def test_snapshot_then_broadcasts() -> None:
    with TestClient(app) as client, client.websocket_connect(LIVE_URL) as ws:
        first = ws.receive_json()
        assert first["type"] == "snapshot"
        assert {"ts", "vehicles", "sensors", "presence", "incidents"} <= set(first)

        assert client.portal is not None
        # The bus is not thread-safe: publish from the app's event loop thread.
        client.portal.call(get_bus().publish, TICK, make_tick(123))
        tick = ws.receive_json()
        assert tick["type"] == "tick"
        assert tick["ts"] == 123
        assert tick["vehicles"][0]["id"] == 7

        event = AccessEvent(
            ts=124, employee_id=1, card_id="C1", sensor_id=1, room_id=None, building_id=1,
            direction=AccessDirection.IN, granted=False,
        )  # fmt: skip
        client.portal.call(get_bus().publish, ACCESS, AccessMessage(event=event))
        assert ws.receive_json()["type"] == "access"


def test_snapshot_reflects_live_state() -> None:
    with TestClient(app) as client:
        assert client.portal is not None
        client.portal.call(get_bus().publish, TICK, make_tick(555))
        with client.websocket_connect(LIVE_URL) as ws:
            snapshot = ws.receive_json()
            assert snapshot["ts"] == 555
            assert snapshot["vehicles"][0]["id"] == 7


class FakeWs:
    def __init__(self, delay: float = 0, fail: bool = False) -> None:
        self.delay = delay
        self.fail = fail
        self.sent: list[str] = []
        self.closed = False

    async def send_text(self, text: str) -> None:
        if self.fail:
            raise RuntimeError("broken")
        await asyncio.sleep(self.delay)
        self.sent.append(text)

    async def close(self) -> None:
        self.closed = True


async def test_hub_drops_slow_and_broken_clients() -> None:
    hub = ConnectionHub(send_timeout=0.05)
    fast, slow, broken = FakeWs(), FakeWs(delay=1), FakeWs(fail=True)
    for fake in (fast, slow, broken):
        hub.connect(fake)  # type: ignore[arg-type]

    await hub.broadcast("hello")

    assert fast.sent == ["hello"]
    assert hub.count == 1
    assert slow.closed and broken.closed
