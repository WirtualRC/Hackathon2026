import time

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.seed.generate_enterprise import load
from app.seed.seed import run
from tests.factories import seed_mini_world
from tests.helpers import AuthHeaders

pytestmark = pytest.mark.db


async def test_scene_structure(
    client: AsyncClient, db_session: AsyncSession, auth_headers: AuthHeaders
) -> None:
    headers = await auth_headers()
    ids = await seed_mini_world(db_session)

    response = await client.get("/api/scene", headers=headers)
    assert response.status_code == 200
    scene = response.json()

    assert set(scene) == {
        "site", "buildings", "zones", "roads", "sensors", "vehicles", "employees",
    }  # fmt: skip
    assert scene["site"] == {"name": "Тестовая площадка", "width": 200, "height": 100}

    b1 = next(b for b in scene["buildings"] if b["code"] == "B1")
    assert b1["id"] == ids.buildings["B1"]
    assert b1["floors"] == 2
    assert b1["footprint"][0] == [20, 20]
    assert [r["code"] for r in b1["rooms"]] == ["B1-1C", "B1-101", "B1-102", "B1-2C", "B1-201"]
    assert all(r["building_id"] == b1["id"] for r in b1["rooms"])

    assert scene["zones"][0]["code"] == "Z-PARK"
    assert scene["zones"][0]["allowed_vehicle_types"] == ["truck"]
    assert scene["roads"]["edges"] == [["n1", "n2"], ["n2", "n3"]]
    node = {"id": "n2", "x": 50, "y": 10, "kind": "junction", "ref": None}
    assert scene["roads"]["nodes"][1] == node

    reader = next(s for s in scene["sensors"] if s["code"] == "S-R101")
    assert reader["room_id"] == ids.rooms["B1-101"]
    assert reader["config"] == {"role": "room"}

    truck = next(v for v in scene["vehicles"] if v["code"] == "TR-01")
    assert truck["home_zone_id"] == ids.zones["Z-PARK"]
    assert set(scene["employees"][0]) == {"id", "full_name", "position", "department"}


async def test_roads(
    client: AsyncClient, db_session: AsyncSession, auth_headers: AuthHeaders
) -> None:
    headers = await auth_headers()
    await seed_mini_world(db_session)
    response = await client.get("/api/roads", headers=headers)
    assert response.status_code == 200
    assert len(response.json()["nodes"]) == 3


async def test_empty_scene(
    client: AsyncClient, db_session: AsyncSession, auth_headers: AuthHeaders
) -> None:
    headers = await auth_headers()
    response = await client.get("/api/scene", headers=headers)
    assert response.status_code == 200
    assert response.json()["buildings"] == []
    assert response.json()["roads"] == {"nodes": [], "edges": []}


async def test_full_seed_is_fast_and_small(
    client: AsyncClient, db_session: AsyncSession, auth_headers: AuthHeaders
) -> None:
    headers = await auth_headers()
    await run(db_session, load(), reset=False)
    await client.get("/api/scene", headers=headers)  # warm-up
    started = time.perf_counter()
    response = await client.get("/api/scene", headers=headers)
    elapsed = time.perf_counter() - started
    assert response.status_code == 200
    assert elapsed < 0.3
    assert len(response.content) < 1_000_000
