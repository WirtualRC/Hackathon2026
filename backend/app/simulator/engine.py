"""The simulation loop: 1 Hz in real time, `clock.speed` seconds of sim time per tick.

The simulator knows nothing about WebSocket, the database (beyond loading the world)
or the rules: it moves agents and publishes WS message models to the bus.
"""

import asyncio
import logging
import time
from collections.abc import Callable, Mapping
from datetime import datetime, timedelta
from random import Random
from zoneinfo import ZoneInfo

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import bus as topics
from app.core.bus import EventBus, Subscription
from app.core.clock import SimClock, to_epoch_ms
from app.core.state import get_state
from app.schemas.ws import SensorState, TickMessage
from app.simulator.agents import build_agents
from app.simulator.agents.base import Agent, SimContext
from app.simulator.config import DEFAULT_CONFIG, SimConfig
from app.simulator.state import SimWorldState
from app.simulator.world import World, load_world

logger = logging.getLogger(__name__)

TICK_INTERVAL = 1.0  # real seconds
MAX_DT = 60.0  # sim seconds per tick, caps catch-up after a stall
MAX_LAG = 5.0  # real seconds behind schedule before the loop resynchronises


class Simulator:
    def __init__(
        self,
        world: World,
        clock: SimClock,
        bus: EventBus,
        *,
        seed: int,
        tz: str,
        restored: Mapping[int, SensorState] | None = None,
        config: SimConfig = DEFAULT_CONFIG,
    ) -> None:
        self.clock = clock
        self.bus = bus
        self.rng = Random(seed)
        self.tz = ZoneInfo(tz)
        self.config = config
        self.state = SimWorldState(world, restored)
        self.last_now: datetime | None = None
        self.ticks = 0
        self._waiters: list[asyncio.Future[None]] = []
        self._load(world)

    @property
    def world(self) -> World:
        return self.ctx.world

    def _load(self, world: World) -> None:
        self.ctx = SimContext(
            world=world, state=self.state, rng=self.rng, tz=self.tz, config=self.config
        )
        self.agents: list[Agent] = build_agents(self.ctx)
        get_state().set_world_index(world.presence_index())

    def reload(self, world: World) -> None:
        """New reference data: keep vehicle / sensor state by id, rebuild the agents."""
        charging = self.ctx.charging
        self.state.retain(world)
        self._load(world)
        self.ctx.charging = {k: v for k, v in charging.items() if k in world.vehicles}
        logger.info("simulator: world reloaded (%d agents)", len(self.agents))

    def agent[A](self, cls: type[A]) -> A | None:
        """The first agent of a class (demo scenarios reach their hooks this way)."""
        return next((a for a in self.agents if isinstance(a, cls)), None)

    def emit(self, topic: str, msg: BaseModel) -> None:
        self.bus.publish(topic, msg)

    def step(self) -> TickMessage:
        """One tick: every agent moves, then the tick goes to the bus."""
        now = self.clock.now()
        dt = 0.0
        if self.last_now is not None:
            dt = min(max((now - self.last_now).total_seconds(), 0.0), MAX_DT)
        self.last_now = now
        for agent in self.agents:
            try:
                agent.step(now, dt, self.emit)
            except Exception:
                logger.exception("simulator agent %r failed", agent)
        tick = self.state.tick_message(to_epoch_ms(now))
        self.bus.publish(topics.TICK, tick)
        self.ticks += 1
        waiters, self._waiters = self._waiters, []
        for fut in waiters:
            if not fut.done():
                fut.set_result(None)
        return tick

    async def next_tick(self) -> None:
        fut: asyncio.Future[None] = asyncio.get_running_loop().create_future()
        self._waiters.append(fut)
        await fut

    async def wait(self, seconds: float) -> None:
        """Sleep for `seconds` of simulation time (demo scenarios)."""
        start = self.last_now or self.clock.now()
        until = start + timedelta(seconds=seconds)
        while self.last_now is None or self.last_now < until:
            await self.next_tick()

    async def run(self) -> None:
        """Tick at a fixed real-time rate without drift."""
        loop = asyncio.get_running_loop()
        next_at = loop.time()
        while True:
            started = time.perf_counter()
            try:
                self.step()
            except Exception:
                logger.exception("simulator tick failed")
            took = time.perf_counter() - started
            if took > 0.5:
                logger.warning("simulator tick took %.2f s", took)
            next_at += TICK_INTERVAL
            delay = next_at - loop.time()
            if delay < -MAX_LAG:
                next_at, delay = loop.time(), 0.0
            await asyncio.sleep(max(0.0, delay))

    async def watch_config(
        self, sub: Subscription, sessionmaker: Callable[[], AsyncSession]
    ) -> None:
        """Reload the world on `config_changed` (CRUD in the admin section)."""
        async with sub:
            async for _topic, _msg in sub:
                try:
                    async with sessionmaker() as session:
                        world = await load_world(session)
                except Exception:
                    logger.exception("simulator: world reload failed")
                    continue
                if world.buildings:
                    self.reload(world)


_simulator: Simulator | None = None


def get_simulator() -> Simulator | None:
    return _simulator


def set_simulator(sim: Simulator | None) -> None:
    global _simulator
    _simulator = sim
