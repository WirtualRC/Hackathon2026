import asyncio
import contextlib
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, FastAPI

from app.api import analytics, auth, demo, history, incidents, reference, scene, ws
from app.config import get_settings
from app.core import bus as topics
from app.core.bus import EventBus, get_bus
from app.core.clock import SimClock, init_clock
from app.core.security import get_current_user, require_role
from app.core.state import get_state
from app.db.session import SessionLocal
from app.models.enums import UserRole
from app.notify.telegram import TelegramNotifier
from app.notify.telegram_api import TelegramApi
from app.rules.context import RuleContext
from app.rules.engine import RULE_TOPICS, RuleEngine
from app.rules.manager import IncidentManager, get_incident_manager, set_incident_manager
from app.rules.rules import all_rules
from app.schemas.ws import IncidentMessage, SensorState
from app.services.history import sensors_before
from app.simulator.engine import Simulator, set_simulator
from app.simulator.world import World, load_world
from app.storage.writer import WRITER_TOPICS, TelemetryWriter

logger = logging.getLogger(__name__)


async def load_startup_world(clock: SimClock) -> tuple[World, dict[int, SensorState]] | None:
    """The world and the last sensor states. No DB / no seed: log and run without them."""
    try:
        async with SessionLocal() as session:
            world = await load_world(session)
            restored = await sensors_before(session, clock.now())
    except Exception:
        logger.exception("simulator and rules disabled: cannot load the world")
        return None
    if not world.buildings:
        logger.error(
            "simulator and rules disabled: the world is empty, run `python -m app.seed.seed`"
        )
        return None
    return world, restored


async def reload_world() -> World:
    async with SessionLocal() as session:
        return await load_world(session)


async def start_rules(world: World, clock: SimClock, bus: EventBus) -> list[asyncio.Task[None]]:
    manager = IncidentManager(SessionLocal, bus, clock.now)
    try:
        open_incidents = await manager.load_open()
    except Exception:
        logger.exception("rules disabled: cannot load open incidents")
        return []
    state = get_state()
    for dto in open_incidents:
        state.apply_incident(IncidentMessage(action="updated", incident=dto))
    set_incident_manager(manager)
    ctx = RuleContext(world)
    ctx.assume_active(d.dedup_key for d in open_incidents if d.details.get("condition_active"))
    engine = RuleEngine(ctx, manager, all_rules(), reload_world)
    sub = bus.subscribe(*RULE_TOPICS, maxsize=5000)
    return [asyncio.create_task(engine.run(sub), name="rules-engine")]


def start_simulator(
    world: World,
    restored: dict[int, SensorState],
    clock: SimClock,
    bus: EventBus,
    seed: int,
    tz: str,
) -> list[asyncio.Task[None]]:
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
    telegram_api = None
    if settings.TELEGRAM_BOT_TOKEN and settings.telegram_chat_ids:
        telegram_api = TelegramApi(settings.TELEGRAM_API_URL, settings.TELEGRAM_BOT_TOKEN)
        notifier = TelegramNotifier(
            telegram_api,
            settings.telegram_chat_ids,
            ZoneInfo(settings.SIM_TZ),
            get_incident_manager,
            SessionLocal,
        )
        tasks += [
            asyncio.create_task(
                notifier.run_outgoing(bus.subscribe(topics.INCIDENT)), name="telegram-outgoing"
            ),
            asyncio.create_task(notifier.run_polling(), name="telegram-polling"),
        ]
    startup = None
    if settings.SIM_ENABLED or settings.RULES_ENABLED:
        startup = await load_startup_world(clock)
    if startup is not None:
        world, restored = startup
        # Rules subscribe before the simulator publishes its first tick.
        if settings.RULES_ENABLED:
            tasks += await start_rules(world, clock, bus)
        if settings.SIM_ENABLED:
            tasks += start_simulator(
                world, restored, clock, bus, settings.SIM_SEED, settings.SIM_TZ
            )
    try:
        yield
    finally:
        set_simulator(None)
        set_incident_manager(None)
        for task in tasks:
            task.cancel()
        for task in tasks:
            with contextlib.suppress(asyncio.CancelledError):
                await task
        if telegram_api is not None:
            await telegram_api.aclose()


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
api_router.include_router(incidents.router, dependencies=logged_in)
api_router.include_router(demo.router, dependencies=[Depends(require_role(UserRole.ADMIN))])
api_router.include_router(reference.router)
app.include_router(api_router)
app.include_router(ws.router)
