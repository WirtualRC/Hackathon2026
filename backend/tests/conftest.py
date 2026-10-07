import asyncio
from collections.abc import AsyncIterator, Iterator
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession
from sqlalchemy.pool import NullPool

from app.config import get_settings
from app.db.base import Base
from app.db.session import SessionMaker, get_session, make_engine, make_sessionmaker
from app.main import app

BACKEND_DIR = Path(__file__).resolve().parent.parent
TEST_DB_URL = get_settings().TEST_DATABASE_URL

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
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    cfg.attributes["url"] = TEST_DB_URL
    cfg.attributes["configure_logger"] = False
    command.upgrade(cfg, "head")
    return None


def _ensure_test_db() -> str | None:
    """Connect once and migrate the test DB. Returns an error message if it is unusable."""
    global _db_checked, _db_error
    if not _db_checked:
        _db_checked = True
        # A separate thread: asyncio.run (here and in alembic env.py) must not touch the
        # event loop that pytest-asyncio manages in the main thread.
        with ThreadPoolExecutor(max_workers=1) as pool:
            _db_error = pool.submit(_connect_and_migrate).result()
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
