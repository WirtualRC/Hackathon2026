from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=("../.env", ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    POSTGRES_USER: str = "logistics"
    POSTGRES_PASSWORD: str = "logistics"
    POSTGRES_DB: str = "logistics"
    DB_PORT: int = 5432
    DATABASE_URL: str = "postgresql+asyncpg://logistics:logistics@localhost:5432/logistics"
    TEST_DATABASE_URL: str = (
        "postgresql+asyncpg://logistics:logistics@localhost:5432/logistics_test"
    )

    # HS256 wants >= 32 bytes; PyJWT warns on shorter keys.
    JWT_SECRET: str = "change-me-in-prod-please-32-bytes-min"
    JWT_TTL_HOURS: int = 12

    # Batch-write telemetry from the bus into the DB (app.storage.writer).
    WRITER_ENABLED: bool = True

    SIM_ENABLED: bool = True
    # Rules engine and incidents (app.rules); needs the database.
    RULES_ENABLED: bool = True
    # "now", "HH:MM" (today in SIM_TZ) or an ISO datetime; see core.clock.parse_sim_start.
    SIM_START: str = "07:45"
    SIM_SPEED: float = 1.0
    SIM_SEED: int = 42
    SIM_TZ: str = "Europe/Moscow"

    ADMIN_PASSWORD: str = "admin"
    DISPATCHER_PASSWORD: str = "dispatcher"
    SECURITY_PASSWORD: str = "security"

    # Critical incidents to Telegram (app.notify); off while the token or the chat list is empty.
    TELEGRAM_BOT_TOKEN: str = ""
    # Comma-separated chat ids (users or groups), e.g. "123456,-1001234567890".
    TELEGRAM_CHAT_IDS: str = ""
    # A proxy or a local Bot API server can replace the public endpoint.
    TELEGRAM_API_URL: str = "https://api.telegram.org"

    @property
    def telegram_chat_ids(self) -> list[int]:
        return [int(part) for part in self.TELEGRAM_CHAT_IDS.split(",") if part.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
