from datetime import timedelta

import pytest
from fastapi import APIRouter, Depends, FastAPI
from fastapi.testclient import TestClient
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.websockets import WebSocketDisconnect

from app.api.ws import WS_UNAUTHORIZED
from app.core.security import create_access_token, decode_token, require_role
from app.db.session import get_session
from app.main import app
from app.models import User
from app.models.enums import UserRole
from app.seed.seed import seed_users
from tests.helpers import AuthHeaders


async def login(client: AsyncClient, login: str, password: str) -> tuple[int, dict]:
    response = await client.post("/api/auth/login", json={"login": login, "password": password})
    return response.status_code, response.json()


@pytest.mark.db
async def test_login_and_me(client: AsyncClient, db_session: AsyncSession) -> None:
    await seed_users(db_session)
    await db_session.commit()

    status, body = await login(client, "dispatcher", "dispatcher")
    assert status == 200
    assert body["token_type"] == "bearer"
    assert body["user"]["role"] == "dispatcher"
    assert "password_hash" not in body["user"]

    headers = {"Authorization": f"Bearer {body['access_token']}"}
    me = await client.get("/api/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["login"] == "dispatcher"


@pytest.mark.db
async def test_seed_users_is_idempotent(db_session: AsyncSession) -> None:
    assert await seed_users(db_session) == 3
    assert await seed_users(db_session) == 0
    logins = set(await db_session.scalars(select(User.login)))
    assert logins == {"admin", "dispatcher", "security"}


@pytest.mark.db
async def test_wrong_password_and_inactive_user(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await seed_users(db_session)
    await db_session.commit()
    status, body = await login(client, "admin", "nope")
    assert status == 401
    assert body["detail"] == "Неверный логин или пароль"
    assert (await login(client, "ghost", "admin"))[0] == 401

    admin = await db_session.scalar(select(User).where(User.login == "admin"))
    assert admin is not None
    admin.is_active = False
    await db_session.commit()
    assert (await login(client, "admin", "admin"))[0] == 401


@pytest.mark.db
async def test_protected_routes_need_valid_token(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    assert (await client.get("/api/scene")).status_code == 401
    assert (await client.get("/api/auth/me")).status_code == 401

    bad = {"Authorization": "Bearer not-a-jwt"}
    assert (await client.get("/api/scene", headers=bad)).status_code == 401

    headers = await auth_headers(UserRole.SECURITY)
    token = decode_token(headers["Authorization"].removeprefix("Bearer "))
    assert token is not None
    expired = create_access_token(token.user_id, token.role, ttl=timedelta(seconds=-1))
    response = await client.get("/api/scene", headers={"Authorization": f"Bearer {expired}"})
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"

    assert (await client.get("/api/scene", headers=headers)).status_code == 200
    assert (await client.get("/api/health")).status_code == 200


@pytest.mark.db
async def test_require_role(auth_headers: AuthHeaders, db_session: AsyncSession) -> None:
    router = APIRouter()

    @router.post("/write", dependencies=[Depends(require_role(UserRole.ADMIN))])
    async def write() -> dict[str, bool]:
        return {"ok": True}

    probe = FastAPI()
    probe.include_router(router)

    async def session_override():  # same test DB session as auth_headers
        yield db_session

    probe.dependency_overrides[get_session] = session_override
    async with AsyncClient(transport=ASGITransport(app=probe), base_url="http://t") as c:
        security = await auth_headers(UserRole.SECURITY)
        assert (await c.post("/write", headers=security)).status_code == 403
        assert (await c.post("/write", headers=security)).json()["detail"] == "Недостаточно прав"
        admin = await auth_headers(UserRole.ADMIN)
        assert (await c.post("/write", headers=admin)).status_code == 200
        assert (await c.post("/write")).status_code == 401


@pytest.mark.parametrize("query", ["", "?token=garbage"])
def test_ws_rejects_missing_or_bad_token(query: str) -> None:
    with TestClient(app) as client, client.websocket_connect(f"/ws/live{query}") as ws:
        with pytest.raises(WebSocketDisconnect) as exc:
            ws.receive_json()
        assert exc.value.code == WS_UNAUTHORIZED
