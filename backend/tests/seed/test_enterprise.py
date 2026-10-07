from app.seed.generate_enterprise import OUTPUT, build_world, dumps, load
from app.seed.validation import validate


def test_committed_world_is_valid() -> None:
    assert validate(load()) == []


def test_generator_is_deterministic_and_up_to_date() -> None:
    # Regenerate with `uv run python -m app.seed.generate_enterprise` when this fails.
    assert dumps(build_world()) == OUTPUT.read_text(encoding="utf-8")


def test_validation_catches_errors() -> None:
    world = load()
    world["buildings"][0]["rooms"] = [
        r for r in world["buildings"][0]["rooms"] if r["type"] != "corridor"
    ]
    world["sensors"][0]["x"] = 10_000
    errors = validate(world)
    assert any("corridors instead of 1" in e for e in errors)
    assert any("outside the site" in e for e in errors)
