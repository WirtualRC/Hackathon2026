"""Rules engine: bus messages -> rules -> findings -> IncidentManager.

Knows nothing about the simulator: it only reads WS messages from the bus.
"""

import logging
from collections.abc import Awaitable, Callable
from typing import Any

from app.core import bus as topics
from app.core.bus import Subscription
from app.rules.base import Finding, Rule
from app.rules.context import RuleContext
from app.rules.manager import IncidentManager
from app.schemas.ws import AccessMessage, CheckpointMessage, TickMessage
from app.simulator.world import World

logger = logging.getLogger(__name__)

RULE_TOPICS = (topics.TICK, topics.ACCESS, topics.CHECKPOINT, topics.CONFIG_CHANGED)


class RuleEngine:
    def __init__(
        self,
        ctx: RuleContext,
        manager: IncidentManager,
        rules: list[Rule],
        load_world: Callable[[], Awaitable[World]] | None = None,
    ) -> None:
        self.ctx = ctx
        self.manager = manager
        self.rules = rules
        self.load_world = load_world

    def _call(self, rule: Rule, payload: Any) -> list[Finding]:
        match payload:
            case TickMessage():
                return rule.on_tick(self.ctx, payload)
            case AccessMessage(event=event):
                return rule.on_access(self.ctx, event)
            case CheckpointMessage(event=event):
                return rule.on_checkpoint(self.ctx, event)
        return []

    def evaluate(self, payload: Any) -> tuple[list[Finding], int | None]:
        """Run every rule on one message. A failing rule is logged and skipped."""
        match payload:
            case TickMessage(ts=ts):
                self.ctx.observe_tick(payload)
            case AccessMessage(event=event) | CheckpointMessage(event=event):
                ts = event.ts
            case _:
                return [], None
        findings: list[Finding] = []
        for rule in self.rules:
            try:
                findings.extend(self._call(rule, payload))
            except Exception:
                logger.exception("rule %s failed on %s", type(rule).__name__, payload.type)
        return findings, ts

    async def handle(self, topic: str, payload: Any) -> None:
        if topic == topics.CONFIG_CHANGED:
            if self.load_world is not None:
                world = await self.load_world()
                if world.buildings:
                    self.ctx.world = world
            return
        findings, ts = self.evaluate(payload)
        if findings and ts is not None:
            await self.manager.apply(findings, ts)

    async def run(self, sub: Subscription) -> None:
        async with sub:
            async for topic, payload in sub:
                try:
                    await self.handle(topic, payload)
                except Exception:
                    logger.exception("rules engine failed on %s", topic)
