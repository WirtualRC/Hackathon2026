from typing import Any

from sqlalchemy import String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin

SITE_KEY = "site"
ROADS_KEY = "roads"


class SiteConfig(TimestampMixin, Base):
    """Key-value config: "site" ({name, width, height}) and "roads" ({nodes, edges})."""

    __tablename__ = "site_config"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[Any] = mapped_column(JSONB)
