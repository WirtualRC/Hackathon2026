from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    # TODO: start background tasks here (simulator, rules engine, storage writer,
    # WebSocket broadcaster) and cancel them on shutdown.
    yield


app = FastAPI(title="Logistics Monitor", lifespan=lifespan)

api_router = APIRouter(prefix="/api")


@api_router.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


app.include_router(api_router)
