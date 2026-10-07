from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query, status

from app.api.deps import SessionDep
from app.schemas.history import HistoryChunk, HistoryEvent
from app.services.history import MAX_SPAN_MS, history_chunk, load_events, ms_to_dt

router = APIRouter(prefix="/history", tags=["history"])

FromMs = Annotated[int, Query(alias="from", description="epoch ms, inclusive")]
ToMs = Annotated[int, Query(description="epoch ms, exclusive")]
EventType = Literal["access", "checkpoint", "incident"]


def _check_range(from_ms: int, to_ms: int) -> None:
    if to_ms <= from_ms:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "`to` должен быть больше `from`")


@router.get("/frames")
async def frames(
    session: SessionDep,
    from_ms: FromMs,
    to: ToMs,
    step: Annotated[int, Query(ge=1000, le=60_000, description="bucket, ms")] = 1000,
) -> HistoryChunk:
    """A replayable chunk (≤ 15 min): initial state at `from`, tick frames and events."""
    _check_range(from_ms, to)
    if to - from_ms > MAX_SPAN_MS:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "Интервал истории не больше 15 минут"
        )
    return await history_chunk(session, from_ms, to, step)


@router.get("/events")
async def events(
    session: SessionDep,
    from_ms: FromMs,
    to: ToMs,
    types: Annotated[list[EventType] | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=5000)] = 500,
    room_id: Annotated[int | None, Query(description="only access events of this room")] = None,
) -> list[HistoryEvent]:
    """Access, checkpoint and incident events ascending by time (the latest `limit`)."""
    _check_range(from_ms, to)
    return await load_events(
        session,
        ms_to_dt(from_ms),
        ms_to_dt(to),
        types=types or ("access", "checkpoint", "incident"),
        limit=limit,
        room_id=room_id,
    )
