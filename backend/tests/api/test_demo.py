from collections.abc import Iterator

import pytest
from httpx import AsyncClient

from app.config import get_settings
from app.core.bus import EventBus
from app.core.clock import get_clock, init_clock
from app.models.enums import UserRole
from app.seed.generate_enterprise import load
from app.simulator.engine import Simulator, set_simulator
from app.simulator.scenarios import get_runner
from app.simulator.world import World
from tests.helpers import AuthHeaders

pytestmark = pytest.mark.db


@pytest.fixture(autouse=True)
def _clock() -> Iterator[None]:
    init_clock(get_settings())
    yield


@pytest.fixture
def simulator() -> Iterator[Simulator]:
    sim = Simulator(World.from_seed(load()), get_clock(), EventBus(), seed=1, tz="Europe/Moscow")
    set_simulator(sim)
    yield sim
    runner = get_runner()
    if runner is not None:
        runner.stop_all()
    set_simulator(None)


@pytest.mark.parametrize("role", [UserRole.DISPATCHER, UserRole.SECURITY])
async def test_admin_only(client: AsyncClient, auth_headers: AuthHeaders, role: UserRole) -> None:
    h = await auth_headers(role)
    assert (await client.get("/api/demo/scenarios", headers=h)).status_code == 403
    assert (await client.post("/api/demo/stop", headers=h)).status_code == 403
    response = await client.post("/api/demo/sim", json={"speed": 5}, headers=h)
    assert response.status_code == 403


async def test_list_scenarios(client: AsyncClient, auth_headers: AuthHeaders) -> None:
    response = await client.get("/api/demo/scenarios", headers=await auth_headers())
    assert response.status_code == 200
    names = [s["name"] for s in response.json()]
    assert "fire_warehouse" in names and len(names) == 5
    assert all(s["title"] and s["running"] is False for s in response.json())


async def test_run_needs_a_simulator(client: AsyncClient, auth_headers: AuthHeaders) -> None:
    h = await auth_headers()
    response = await client.post("/api/demo/scenarios/fire_warehouse/run", headers=h)
    assert response.status_code == 503
    assert (await client.post("/api/demo/scenarios/nope/run", headers=h)).status_code == 404
    assert (await client.post("/api/demo/stop", headers=h)).json() == {"stopped": []}


async def test_run_and_stop(
    client: AsyncClient, auth_headers: AuthHeaders, simulator: Simulator
) -> None:
    h = await auth_headers()
    response = await client.post("/api/demo/scenarios/fire_warehouse/run", headers=h)
    assert response.status_code == 202
    assert response.json() == {"name": "fire_warehouse", "title": "Пожар на складе WH-1"}
    listed = (await client.get("/api/demo/scenarios", headers=h)).json()
    assert {s["name"]: s["running"] for s in listed}["fire_warehouse"] is True
    response = await client.post("/api/demo/stop", headers=h)
    assert response.json() == {"stopped": ["fire_warehouse"]}


@pytest.mark.parametrize("speed", [1, 5, 10, 30])
async def test_set_speed(client: AsyncClient, auth_headers: AuthHeaders, speed: int) -> None:
    response = await client.post(
        "/api/demo/sim", json={"speed": speed}, headers=await auth_headers()
    )
    assert response.status_code == 200 and response.json() == {"speed": speed}
    assert get_clock().speed == speed


@pytest.mark.parametrize("speed", [0, 2, 100, "fast"])
async def test_bad_speed(client: AsyncClient, auth_headers: AuthHeaders, speed: object) -> None:
    response = await client.post(
        "/api/demo/sim", json={"speed": speed}, headers=await auth_headers()
    )
    assert response.status_code == 422
