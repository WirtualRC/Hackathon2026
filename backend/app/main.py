import asyncio
import contextlib
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import APIRouter, Depends, FastAPI

from app.api import analytics, auth, history, reference, scene, ws
from app.config import get_settings
from app.core import bus as topics
from app.core.bus import EventBus, get_bus
from app.core.clock import SimClock, init_clock
from app.core.security import get_current_user
from app.core.state import get_state
from app.db.session import SessionLocal
from app.services.history import sensors_before
from app.simulator.engine import Simulator, set_simulator
from app.simulator.world import load_world
from app.storage.writer import WRITER_TOPICS, TelemetryWriter

logger = logging.getLogger(__name__)


async def start_simulator(
    clock: SimClock, bus: EventBus, seed: int, tz: str
) -> list[asyncio.Task[None]]:
    """Load the world and start the simulator. No world / no DB: log and run without it."""
    try:
        async with SessionLocal() as session:
            world = await load_world(session)
            restored = await sensors_before(session, clock.now())
    except Exception:
        logger.exception("simulator disabled: cannot load the world")
        return []
    if not world.buildings:
        logger.error("simulator disabled: the world is empty, run `python -m app.seed.seed`")
        return []
    sim = Simulator(world, clock, bus, seed=seed, tz=tz, restored=restored)
    set_simulator(sim)
    config_sub = bus.subscribe(topics.CONFIG_CHANGED)
    return [
        asyncio.create_task(sim.run(), name="simulator"),
        asyncio.create_task(sim.watch_config(config_sub, SessionLocal), name="simulator-config"),
    ]


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    clock = init_clock(settings)
    bus = get_bus()
    get_state().attach(bus)

    # Subscribe before any task runs, so nothing published from now on is missed.
    tasks = [
        asyncio.create_task(
            ws.run_broadcaster(bus.subscribe(*ws.LIVE_TOPICS), ws.get_hub()), name="ws-broadcaster"
        )
    ]
    if settings.WRITER_ENABLED:
        writer = TelemetryWriter(bus.subscribe(*WRITER_TOPICS, maxsize=20_000), SessionLocal)
        tasks.append(asyncio.create_task(writer.run(), name="telemetry-writer"))
    # TODO(B-09): rules engine task (subscribe before the simulator starts).
    if settings.SIM_ENABLED:
        tasks += await start_simulator(clock, bus, settings.SIM_SEED, settings.SIM_TZ)
    try:
        yield
    finally:
        set_simulator(None)
        for task in tasks:
            task.cancel()
        for task in tasks:
            with contextlib.suppress(asyncio.CancelledError):
                await task


app = FastAPI(title="Logistics Monitor", lifespan=lifespan)

api_router = APIRouter(prefix="/api")


@api_router.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


# Any logged-in role; CRUD routers check write roles themselves.
logged_in = [Depends(get_current_user)]

api_router.include_router(auth.router)
api_router.include_router(scene.router, dependencies=logged_in)
api_router.include_router(history.router, dependencies=logged_in)
api_router.include_router(analytics.router, dependencies=logged_in)
api_router.include_router(reference.router)
app.include_router(api_router)
app.include_router(ws.router)
