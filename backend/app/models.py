from datetime import UTC, date, datetime
from typing import Any, Literal, get_args
from uuid import uuid4

from sqlalchemy import JSON, Column, UniqueConstraint
from sqlmodel import Field, SQLModel


def now() -> datetime:
    return datetime.now(UTC)


PeriodFlow = Literal["light", "medium", "heavy", "very_heavy"]
Flow = Literal["spotting", PeriodFlow]
BLEEDING = get_args(PeriodFlow)  # spotting does not start/extend a period


class User(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    username: str = Field(index=True, unique=True)
    password_hash: str
    display_name: str = ""
    created_at: datetime = Field(default_factory=now)
    onboarded: bool = False
    # cycle defaults used until enough history exists
    cycle_length: int = 28
    period_length: int = 5
    luteal_length: int = 14
    goal: str = "track"  # track | conceive | avoid
    birth_year: int | None = None
    temp_unit: str = "C"
    weight_unit: str = "kg"


class CustomTag(SQLModel, table=True):
    __table_args__ = (UniqueConstraint("user_id", "name_key"),)
    id: str = Field(default_factory=lambda: str(uuid4()), primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True, ondelete="CASCADE")
    name: str
    name_key: str | None = None  # NULL frees the name while archived
    color: str
    icon: str
    archived: bool = False
    created_at: datetime = Field(default_factory=now)


class DayLog(SQLModel, table=True):
    __table_args__ = (UniqueConstraint("user_id", "day"),)

    id: int | None = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True, ondelete="CASCADE")
    day: date = Field(index=True)
    flow: str | None = None
    tags: dict[str, Any] = Field(default_factory=dict, sa_column=Column(JSON, nullable=False))
    temperature: float | None = None  # basal body temp, always °C
    weight: float | None = None  # always kg
    water_ml: int | None = None
    sleep_hours: float | None = None
    notes: str = ""
    updated_at: datetime = Field(default_factory=now)


def has_spotting(log) -> bool:
    return log.flow == "spotting" or "spotting" in log.tags.get("discharge", [])


def has_saved_entry(log: DayLog | None) -> bool:
    if log is None:
        return False
    return bool(
        log.flow
        or any(bool(v) for v in (log.tags or {}).values())
        or log.temperature is not None
        or log.weight is not None
        or log.water_ml is not None
        or log.sleep_hours is not None
        or (log.notes or "").strip()
    )


class ChatMessage(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True, ondelete="CASCADE")
    role: str  # user | assistant
    content: str
    created_at: datetime = Field(default_factory=now)


class InsightCache(SQLModel, table=True):
    __table_args__ = (UniqueConstraint("user_id", "day"),)

    id: int | None = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True, ondelete="CASCADE")
    day: date
    content: str
    created_at: datetime = Field(default_factory=now)


class Setting(SQLModel, table=True):
    """Server-wide key/value settings (e.g. AI provider), editable in-app by the admin."""

    key: str = Field(primary_key=True)
    value: str = ""
