from typing import Literal

from pydantic import BaseModel, ConfigDict

from app.models.enums import UserRole
from app.schemas.base import ResponseModel


class LoginRequest(BaseModel):
    login: str
    password: str


class UserBrief(ResponseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    login: str
    role: UserRole
    full_name: str


class LoginResponse(ResponseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    user: UserBrief
