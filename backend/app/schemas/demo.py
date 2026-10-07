from typing import Literal

from pydantic import BaseModel

from app.schemas.base import ResponseModel

SimSpeed = Literal[1, 5, 10, 30]


class ScenarioInfo(ResponseModel):
    name: str
    title: str
    description: str
    running: bool


class ScenarioStarted(ResponseModel):
    name: str
    title: str


class ScenariosStopped(ResponseModel):
    stopped: list[str]


class SimSpeedIn(BaseModel):
    speed: SimSpeed


class SimSpeedOut(ResponseModel):
    speed: float
