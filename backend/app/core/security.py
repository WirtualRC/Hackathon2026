"""Passwords, JWT access tokens and role checks.

Token expiry uses real wall-clock time on purpose: it is not domain logic, so the
simulation clock does not apply here.
"""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Annotated

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pwdlib import PasswordHash
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db.session import get_session
from app.models import User
from app.models.enums import UserRole

ALGORITHM = "HS256"

_hasher = PasswordHash.recommended()  # argon2id
_bearer = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return _hasher.verify(password, password_hash)
    except Exception:  # malformed hash
        return False


@dataclass(frozen=True)
class TokenData:
    user_id: int
    role: UserRole


def create_access_token(user_id: int, role: UserRole, ttl: timedelta | None = None) -> str:
    settings = get_settings()
    if ttl is None:
        ttl = timedelta(hours=settings.JWT_TTL_HOURS)
    expires = datetime.now(UTC) + ttl
    payload = {"sub": str(user_id), "role": str(role), "exp": expires}
    return jwt.encode(payload, settings.JWT_SECRET, algorithm=ALGORITHM)


def decode_token(token: str) -> TokenData | None:
    """None for a bad signature, expired token or malformed payload."""
    try:
        payload = jwt.decode(token, get_settings().JWT_SECRET, algorithms=[ALGORITHM])
        return TokenData(user_id=int(payload["sub"]), role=UserRole(payload["role"]))
    except (jwt.PyJWTError, KeyError, ValueError):
        return None


def _unauthorized(detail: str = "Требуется вход в систему") -> HTTPException:
    return HTTPException(
        status.HTTP_401_UNAUTHORIZED, detail=detail, headers={"WWW-Authenticate": "Bearer"}
    )


async def get_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> User:
    if credentials is None:
        raise _unauthorized()
    token = decode_token(credentials.credentials)
    if token is None:
        raise _unauthorized("Сессия истекла или токен недействителен")
    user = await session.get(User, token.user_id)
    if user is None or not user.is_active:
        raise _unauthorized("Пользователь не найден или отключён")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


def require_role(*roles: UserRole) -> Callable[..., Awaitable[User]]:
    """Dependency factory: 403 unless the current user has one of `roles`."""

    async def check(user: CurrentUser) -> User:
        if user.role not in roles:
            raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Недостаточно прав")
        return user

    return check
