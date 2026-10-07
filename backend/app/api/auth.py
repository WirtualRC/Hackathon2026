from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select

from app.api.deps import SessionDep
from app.core.security import CurrentUser, create_access_token, verify_password
from app.models import User
from app.schemas.auth import LoginRequest, LoginResponse, UserBrief

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/login")
async def login(body: LoginRequest, session: SessionDep) -> LoginResponse:
    user = await session.scalar(select(User).where(User.login == body.login))
    if user is None or not user.is_active or not verify_password(body.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Неверный логин или пароль")
    return LoginResponse(
        access_token=create_access_token(user.id, user.role),
        user=UserBrief.model_validate(user),
    )


@router.get("/me")
async def me(user: CurrentUser) -> UserBrief:
    return UserBrief.model_validate(user)
