import asyncio

from app.core.bus import ACCESS, CONFIG_CHANGED, TICK, EventBus


async def test_delivers_to_all_subscribers() -> None:
    bus = EventBus()
    a = bus.subscribe(TICK)
    b = bus.subscribe(TICK, ACCESS)
    bus.publish(TICK, 1)
    assert await asyncio.wait_for(anext(a), 1) == (TICK, 1)
    assert await asyncio.wait_for(anext(b), 1) == (TICK, 1)


async def test_filters_by_topic() -> None:
    bus = EventBus()
    sub = bus.subscribe(ACCESS)
    bus.publish(TICK, "skip")
    bus.publish(ACCESS, "take")
    assert await asyncio.wait_for(anext(sub), 1) == (ACCESS, "take")


async def test_overflow_drops_oldest_without_blocking() -> None:
    bus = EventBus()
    sub = bus.subscribe(TICK, maxsize=2)
    for i in range(5):
        bus.publish(TICK, i)
    assert sub.dropped == 3
    assert await anext(sub) == (TICK, 3)
    assert await anext(sub) == (TICK, 4)


async def test_sync_handler_runs_before_subscribers_are_fed() -> None:
    bus = EventBus()
    sub = bus.subscribe(TICK)
    seen: list[tuple[int, bool]] = []

    def handler(payload: int) -> None:
        # The subscriber must not have the message yet.
        seen.append((payload, sub._queue.empty()))

    bus.add_sync_handler(TICK, handler)
    bus.publish(TICK, 7)
    assert seen == [(7, True)]
    assert await anext(sub) == (TICK, 7)


async def test_failing_sync_handler_does_not_break_publish() -> None:
    bus = EventBus()
    sub = bus.subscribe(TICK)

    def broken(_: object) -> None:
        raise RuntimeError("boom")

    bus.add_sync_handler(TICK, broken)
    bus.publish(TICK, 1)
    assert await anext(sub) == (TICK, 1)


async def test_close_ends_iteration_and_unsubscribes() -> None:
    bus = EventBus()
    sub = bus.subscribe(CONFIG_CHANGED)
    received: list[object] = []

    async def consume() -> None:
        async for _, payload in sub:
            received.append(payload)

    task = asyncio.create_task(consume())
    bus.publish(CONFIG_CHANGED, "zone")
    await asyncio.sleep(0)
    sub.close()
    await asyncio.wait_for(task, 1)
    assert received == ["zone"]

    bus.publish(CONFIG_CHANGED, "room")
    assert sub._queue.empty()


async def test_context_manager_closes() -> None:
    bus = EventBus()
    async with bus.subscribe(TICK) as sub:
        bus.publish(TICK, 1)
        assert await anext(sub) == (TICK, 1)
    assert sub.closed
