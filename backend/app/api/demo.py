"""Demo controls for the presentation (admin only): scenarios and simulation speed."""

from fastapi import APIRouter, HTTPException, status

from app.core.clock import get_clock
from app.schemas.demo import (
    ScenarioInfo,
    ScenariosStopped,
    ScenarioStarted,
    SimSpeedIn,
    SimSpeedOut,
)
from app.simulator.scenarios import SCENARIOS, ScenarioRunner, get_runner

router = APIRouter(prefix="/demo", tags=["demo"])


def _runner() -> ScenarioRunner:
    runner = get_runner()
    if runner is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Симулятор не запущен")
    return runner


@router.get("/scenarios")
async def list_scenarios() -> list[ScenarioInfo]:
    runner = get_runner()
    running = runner.running() if runner is not None else set()
    return [
        ScenarioInfo(
            name=s.name, title=s.title, description=s.description, running=s.name in running
        )
        for s in SCENARIOS.values()
    ]


@router.post("/scenarios/{name}/run", status_code=status.HTTP_202_ACCEPTED)
async def run_scenario(name: str) -> ScenarioStarted:
    if name not in SCENARIOS:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Сценарий не найден")
    scenario = _runner().run(name)
    return ScenarioStarted(name=scenario.name, title=scenario.title)


@router.post("/stop")
async def stop_scenarios() -> ScenariosStopped:
    """Stop all scenarios and put the world back to normal."""
    runner = get_runner()
    return ScenariosStopped(stopped=runner.stop_all() if runner is not None else [])


@router.post("/sim")
async def set_sim_speed(body: SimSpeedIn) -> SimSpeedOut:
    clock = get_clock()
    clock.set_speed(body.speed)
    return SimSpeedOut(speed=clock.speed)
