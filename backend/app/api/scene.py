from fastapi import APIRouter

from app.api.deps import SessionDep
from app.schemas.scene import RoadsDTO, SceneDTO
from app.services.scene import load_roads, load_scene

router = APIRouter(tags=["scene"])


@router.get("/scene")
async def get_scene(session: SessionDep) -> SceneDTO:
    return await load_scene(session)


@router.get("/roads")
async def get_roads(session: SessionDep) -> RoadsDTO:
    return await load_roads(session)
