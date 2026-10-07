import asyncio

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.bus import CONFIG_CHANGED, get_bus
from app.models.enums import UserRole
from tests.factories import Ids, rect, seed_mini_world
from tests.helpers import AuthHeaders

pytestmark = pytest.mark.db

BOWTIE = [[0, 0], [10, 10], [10, 0], [0, 10]]


@pytest.fixture
async def world(db_session: AsyncSession) -> Ids:
    return await seed_mini_world(db_session)


@pytest.fixture
async def admin(auth_headers: AuthHeaders) -> dict[str, str]:
    return await auth_headers(UserRole.ADMIN)


def messages(response_json: dict) -> dict[str, str]:
    """422 detail -> {field: msg}."""
    return {d["loc"][-1]: d["msg"] for d in response_json["detail"]}


async def test_building_crud_cycle(client: AsyncClient, world: Ids, admin: dict[str, str]) -> None:
    sub = get_bus().subscribe(CONFIG_CHANGED)
    body = {
        "code": "WH-9",
        "name": "Новый склад",
        "type": "warehouse",
        "footprint": rect(100, 50, 140, 90),
        "floors": 1,
        "floor_height": 8,
        "color": "#123456",
    }
    created = await client.post("/api/buildings", json=body, headers=admin)
    assert created.status_code == 201, created.text
    item = created.json()
    assert item["code"] == "WH-9"
    assert item["footprint"][0] == [100, 50]

    _, msg = await asyncio.wait_for(anext(sub), 1)
    assert msg.entity == "building"

    listed = await client.get("/api/buildings", headers=admin)
    assert [b["code"] for b in listed.json()] == ["CP", "B1", "WH-9"]

    patched = await client.patch(
        f"/api/buildings/{item['id']}", json={"color": "#ff0000"}, headers=admin
    )
    assert patched.status_code == 200
    assert patched.json()["color"] == "#ff0000"
    assert patched.json()["name"] == "Новый склад"

    deleted = await client.delete(f"/api/buildings/{item['id']}", headers=admin)
    assert deleted.status_code == 204
    missing = await client.get(f"/api/buildings/{item['id']}", headers=admin)
    assert missing.status_code == 404
    assert sub.closed is False
    sub.close()


async def test_sensor_crud_and_geometry(
    client: AsyncClient, world: Ids, admin: dict[str, str]
) -> None:
    body = {
        "code": "S-NEW",
        "type": "smoke",
        "name": "Дым",
        "building_id": world.buildings["B1"],
        "room_id": world.rooms["B1-101"],
        "x": 30,
        "y": 25,
        "floor": 1,
        "config": {"threshold": 0.3},
    }
    created = await client.post("/api/sensors", json=body, headers=admin)
    assert created.status_code == 201, created.text
    sensor_id = created.json()["id"]

    # Moving it outside its room is rejected; the stored sensor is unchanged.
    moved = await client.patch(f"/api/sensors/{sensor_id}", json={"x": 70}, headers=admin)
    assert moved.status_code == 422
    assert "вне помещения B1-101" in messages(moved.json())["x"]
    current = await client.get(f"/api/sensors/{sensor_id}", headers=admin)
    assert current.json()["x"] == 30

    wrong_floor = await client.patch(f"/api/sensors/{sensor_id}", json={"floor": 2}, headers=admin)
    assert wrong_floor.status_code == 422
    assert "floor" in messages(wrong_floor.json())

    outside_site = dict(body, code="S-FAR", room_id=None, x=500)
    response = await client.post("/api/sensors", json=outside_site, headers=admin)
    assert response.status_code == 422

    assert (await client.delete(f"/api/sensors/{sensor_id}", headers=admin)).status_code == 204


async def test_invalid_polygons(client: AsyncClient, world: Ids, admin: dict[str, str]) -> None:
    zone = {"code": "Z-BAD", "name": "Плохая", "type": "danger", "polygon": BOWTIE}
    response = await client.post("/api/zones", json=zone, headers=admin)
    assert response.status_code == 422
    assert "самопересекается" in messages(response.json())["polygon"]

    response = await client.post(
        "/api/zones", json=dict(zone, polygon=[[0, 0], [1, 1]]), headers=admin
    )
    assert "не менее 3 точек" in messages(response.json())["polygon"]

    room = {
        "building_id": world.buildings["B1"],
        "floor": 1,
        "code": "B1-999",
        "name": "За стеной",
        "type": "office",
        "polygon": rect(70, 20, 95, 38),  # B1 ends at x = 80
    }
    response = await client.post("/api/rooms", json=room, headers=admin)
    assert response.status_code == 422
    assert "выходит за контур здания B1" in messages(response.json())["polygon"]

    inside = dict(room, polygon=rect(60, 42, 80, 60))
    assert (await client.post("/api/rooms", json=inside, headers=admin)).status_code == 201


async def test_conflicts(client: AsyncClient, world: Ids, admin: dict[str, str]) -> None:
    # B1 has sensors and employees referencing it or its rooms.
    response = await client.delete(f"/api/buildings/{world.buildings['B1']}", headers=admin)
    assert response.status_code == 409
    assert response.json()["detail"] == "Объект используется: датчики"

    duplicate = {
        "code": "TR-01", "plate": "Х000ХХ 77", "type": "truck", "name": "Дубль",
        "max_speed": 40, "energy_type": "fuel",
    }  # fmt: skip
    response = await client.post("/api/vehicles", json=duplicate, headers=admin)
    assert response.status_code == 409
    assert response.json()["detail"] == "Уже существует: code = TR-01"

    dangling = dict(duplicate, code="TR-99", plate="Х999ХХ 77", home_zone_id=12345)
    response = await client.post("/api/vehicles", json=dangling, headers=admin)
    assert response.status_code == 422
    assert messages(response.json())["home_zone_id"] == "Связанный объект не найден"

    response = await client.patch(
        f"/api/vehicles/{world.vehicles['TR-01']}", json={"name": None}, headers=admin
    )
    assert response.status_code == 422


async def test_write_requires_admin(
    client: AsyncClient, world: Ids, auth_headers: AuthHeaders
) -> None:
    dispatcher = await auth_headers(UserRole.DISPATCHER)
    assert (await client.get("/api/zones", headers=dispatcher)).status_code == 200
    body = {"code": "Z-X", "name": "X", "type": "parking", "polygon": rect(1, 1, 5, 5)}
    assert (await client.post("/api/zones", json=body, headers=dispatcher)).status_code == 403
    zone_id = world.zones["Z-PARK"]
    response = await client.delete(f"/api/zones/{zone_id}", headers=dispatcher)
    assert response.status_code == 403
    assert (await client.get("/api/zones")).status_code == 401


async def test_users_never_expose_passwords(
    client: AsyncClient, world: Ids, admin: dict[str, str]
) -> None:
    body = {"login": "operator", "password": "s3cret", "role": "dispatcher", "full_name": "Опер"}
    created = await client.post("/api/users", json=body, headers=admin)
    assert created.status_code == 201
    assert "password" not in created.json() and "password_hash" not in created.json()

    login = await client.post("/api/auth/login", json={"login": "operator", "password": "s3cret"})
    assert login.status_code == 200

    user_id = created.json()["id"]
    await client.patch(f"/api/users/{user_id}", json={"password": "new-pass"}, headers=admin)
    old = await client.post("/api/auth/login", json={"login": "operator", "password": "s3cret"})
    assert old.status_code == 401
    new = await client.post("/api/auth/login", json={"login": "operator", "password": "new-pass"})
    assert new.status_code == 200

    listed = await client.get("/api/users", headers=admin)
    assert all("password_hash" not in u for u in listed.json())
