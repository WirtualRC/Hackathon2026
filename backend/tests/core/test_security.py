from datetime import timedelta

from app.core.security import create_access_token, decode_token, hash_password, verify_password
from app.models.enums import UserRole


def test_password_hash_roundtrip() -> None:
    hashed = hash_password("пароль")
    assert hashed.startswith("$argon2")
    assert verify_password("пароль", hashed)
    assert not verify_password("другой", hashed)
    assert not verify_password("пароль", "not-a-hash")


def test_token_roundtrip() -> None:
    token = decode_token(create_access_token(42, UserRole.SECURITY))
    assert token is not None
    assert token.user_id == 42
    assert token.role is UserRole.SECURITY


def test_expired_and_tampered_tokens_are_rejected() -> None:
    assert decode_token(create_access_token(1, UserRole.ADMIN, ttl=timedelta(seconds=-5))) is None
    token = create_access_token(1, UserRole.ADMIN)
    assert decode_token(token[:-2] + ("A" if token[-2] != "A" else "B") + token[-1]) is None
    assert decode_token("garbage") is None
