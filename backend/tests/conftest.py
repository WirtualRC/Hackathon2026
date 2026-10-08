import asyncio
import os

# Before app imports (settings are cached): tests must not write live telemetry into the
# dev database through the app lifespan.
os.environ["WRITER_ENABLED"] = "false"
os.environ["SIM_ENABLED"] = "false"
os.environ["RULES_ENABLED"] = "false"
os.environ["TELEGRAM_BOT_TOKEN"] = ""
os.environ["JWT_SECRET"] = "test-secret-that-is-at-least-32-bytes"
from collections.abc import AsyncIterator, Iterator

import pytest
from alembic import command
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession
from sqlalchemy.pool import NullPool

from app.core.security import create_access_token
from app.db.base import Base
from app.db.session import SessionMaker, get_session, make_engine, make_sessionmaker
from app.main import app
from app.models import User
from app.models.enums import UserRole
from tests.helpers import (
    TEST_DB_URL,
    TEST_PASSWORD_HASH,
    AuthHeaders,
    alembic_config,
    run_in_thread,
)

_db_error: str | None = None
_db_checked = False


async def _probe_db() -> None:
    engine = make_engine(TEST_DB_URL, poolclass=NullPool)
    try:
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
    finally:
        await engine.dispose()


def _connect_and_migrate() -> str | None:
    try:
        asyncio.run(asyncio.wait_for(_probe_db(), 5))
    except Exception as exc:  # any failure means "no DB": db tests get skipped
        return f"PostgreSQL недоступен ({TEST_DB_URL}): {exc!r}"
    command.upgrade(alembic_config(), "head")
    return None


def _ensure_test_db() -> str | None:
    """Connect once and migrate the test DB. Returns an error message if it is unusable."""
    global _db_checked, _db_error
    if not _db_checked:
        _db_checked = True
        _db_error = run_in_thread(_connect_and_migrate)
    return _db_error


@pytest.fixture(autouse=True)
def _require_db(request: pytest.FixtureRequest) -> None:
    if request.node.get_closest_marker("db") is None:
        return
    error = _ensure_test_db()
    if error is not None:
        pytest.skip(error)


@pytest.fixture
async def db_engine(_require_db: None) -> AsyncIterator[AsyncEngine]:
    # NullPool: asyncpg connections are bound to the event loop, and each test has its own.
    engine = make_engine(TEST_DB_URL, poolclass=NullPool)
    try:
        yield engine
    finally:
        tables = ", ".join(t.name for t in Base.metadata.sorted_tables)
        if tables:
            async with engine.begin() as conn:
                await conn.execute(text(f"TRUNCATE {tables} RESTART IDENTITY CASCADE"))
        await engine.dispose()


@pytest.fixture
def db_sessionmaker(db_engine: AsyncEngine) -> SessionMaker:
    return make_sessionmaker(db_engine)


@pytest.fixture
async def db_session(db_sessionmaker: SessionMaker) -> AsyncIterator[AsyncSession]:
    async with db_sessionmaker() as session:
        yield session


@pytest.fixture
def _override_session(request: pytest.FixtureRequest) -> Iterator[None]:
    """Point the app's get_session at the test DB when the test uses it."""
    if request.node.get_closest_marker("db") is None:
        yield
        return
    maker: SessionMaker = request.getfixturevalue("db_sessionmaker")

    async def _get_session() -> AsyncIterator[AsyncSession]:
        async with maker() as session:
            yield session

    app.dependency_overrides[get_session] = _get_session
    try:
        yield
    finally:
        app.dependency_overrides.pop(get_session, None)


@pytest.fixture
async def client(_override_session: None) -> AsyncIterator[AsyncClient]:
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac


@pytest.fixture
def auth_headers(db_session: AsyncSession) -> AuthHeaders:
    """`await auth_headers(UserRole.DISPATCHER)` -> Authorization header of a fresh user."""

    async def make(role: UserRole = UserRole.ADMIN) -> dict[str, str]:
        login = f"test-{role}"
        user = await db_session.scalar(select(User).where(User.login == login))
        if user is None:
            user = User(
                login=login, password_hash=TEST_PASSWORD_HASH, role=role, full_name=f"Тест {role}"
            )
            db_session.add(user)
            await db_session.commit()
        return {"Authorization": f"Bearer {create_access_token(user.id, user.role)}"}

    return make
