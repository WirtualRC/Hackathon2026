from pydantic import BaseModel, ConfigDict


class ResponseModel(BaseModel):
    """Response-only model: fields with defaults are still required in the OpenAPI schema,
    so generated TS types do not mark always-present fields as optional."""

    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
