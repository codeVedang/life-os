import os
import secrets
import threading
import tempfile
from contextvars import ContextVar
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from dateutil.rrule import rrulestr
from dotenv import load_dotenv
from fastapi import HTTPException
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import JSON, create_engine, select
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker

load_dotenv()
root = Path(os.getenv("DATA_DIR", "data"))
root.mkdir(exist_ok=True)


UTC = timezone.utc
lock = threading.RLock()
firebase_mode = os.getenv("LIFE_FIREBASE") == "1"
firestore_enabled = firebase_mode or os.getenv("LIFE_LOCAL_FIRESTORE") == "1"
if firestore_enabled:
    projection = tempfile.TemporaryDirectory(
        prefix="life-firestore-", ignore_cleanup_errors=True
    )
    engine = create_engine(f"sqlite:///{projection.name}/cache.db")
else:
    engine = create_engine(os.getenv("DATABASE_URL") or f"sqlite:///{root}/life.db")
workspace = ContextVar("workspace", default=None)


class WorkspaceSessions(sessionmaker):
    def __call__(self, **kwargs):
        if firebase_mode:
            active = workspace.get()
            if active is None or active.failed:
                raise HTTPException(503, "Workspace unavailable.")
            kwargs.update(bind=active.engine, info={"workspace": active})
        return super().__call__(**kwargs)


Session = WorkspaceSessions(engine, expire_on_commit=False)


def uid():
    return secrets.token_hex(16)


def now():
    return datetime.now(UTC)


class Base(DeclarativeBase):
    pass


class Record(Base):
    __tablename__ = "calendar_events"
    id: Mapped[str] = mapped_column(primary_key=True, default=uid)
    data: Mapped[dict] = mapped_column(JSON)
    version: Mapped[int] = mapped_column(default=1)
    deleted: Mapped[bool] = mapped_column(default=False)
    remote: Mapped[str | None] = mapped_column(unique=True)
    etag: Mapped[str | None]
    dirty: Mapped[bool] = mapped_column(default=True)
    conflict: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    __mapper_args__ = {"version_id_col": version}


class Setting(Base):
    __tablename__ = "calendar_settings"
    key: Mapped[str] = mapped_column(primary_key=True)
    value: Mapped[dict] = mapped_column(JSON)


class Log(Base):
    __tablename__ = "external_history"
    id: Mapped[int] = mapped_column(primary_key=True)
    stamp: Mapped[str]
    action: Mapped[str]
    event: Mapped[str]


def audit(db, action, eid=""):
    db.add(Log(stamp=now().isoformat(), action=action, event=eid))


def get(db, key, default=None):
    s = db.get(Setting, key)
    return s.value if s else default


def put(db, key, value):
    db.merge(Setting(key=key, value=value))


def zone(name):
    try:
        return ZoneInfo(name)
    except (ValueError, ZoneInfoNotFoundError):
        raise HTTPException(422, "Unknown time zone")


class Event(BaseModel):
    title: str = Field(min_length=1, max_length=500)
    start: datetime
    end: datetime
    tz: str
    allDay: bool = False
    notes: str = Field("", max_length=16000)
    place: str = Field("", max_length=1000)
    cat: Literal["Personal", "Health", "Study", "Important", "Work", "Other"] = (
        "Personal"
    )
    kind: Literal[
        "Event",
        "Task",
        "Deadline",
        "Important date",
        "Family",
        "Pet care",
        "Household",
        "Interview",
        "Learning",
    ] = "Event"
    status: Literal["Scheduled", "Completed", "Cancelled"] = "Scheduled"
    repeat: Literal["", "DAILY", "WEEKLY", "MONTHLY", "YEARLY"] = ""
    until: date | None = None
    reminders: list[int] = Field(default_factory=list, max_length=5)

    @model_validator(mode="after")
    def validate_times(self):
        tz = zone(self.tz)
        for field in ("start", "end"):
            value = getattr(self, field)
            if value.tzinfo:
                value = value.astimezone(tz).replace(tzinfo=None)
            if self.allDay:
                value = datetime.combine(value.date(), datetime.min.time())
            if (
                value.replace(tzinfo=tz)
                .astimezone(UTC)
                .astimezone(tz)
                .replace(tzinfo=None)
                != value
            ):
                raise ValueError("Time falls in a daylight saving gap")
            setattr(self, field, value)
        if (
            not self.title.strip()
            or self.start >= self.end
            or self.end - self.start > timedelta(days=366)
        ):
            raise ValueError("Enter a title and end after start, within one year")
        if self.repeat and self.until and self.until < self.start.date():
            raise ValueError("Repeat end precedes the first date")
        if any(m < 0 or m > 40320 for m in self.reminders):
            raise ValueError("Choose reminders within four weeks")
        self.reminders = sorted(set(self.reminders))
        return self


def iso(dt):
    return dt.isoformat(timespec="seconds")


def instances(data, lo, hi):
    """Window in UTC. Repeat in wall time so DST does not move appointments."""
    tz = zone(data["tz"])
    first = datetime.fromisoformat(data["start"]).replace(tzinfo=tz)
    duration = datetime.fromisoformat(data["end"]).replace(tzinfo=tz) - first
    dates = [first]
    rule = data.get("rule") or ("FREQ=" + data["repeat"] if data.get("repeat") else "")
    if rule:
        recurrence = rrulestr(rule, dtstart=first)
        dates = recurrence.between(
            (lo - duration - timedelta(days=1)).astimezone(tz),
            (hi + timedelta(days=1)).astimezone(tz),
            inc=True,
        )
    for start in dates:
        day = str(start.date())
        if data.get("until") and day > data["until"]:
            break
        if day in data.get("exclude", []):
            continue
        end = start + duration
        if end > lo and start < hi:
            yield start, end


def entries(db, lo, hi):
    for row in db.scalars(select(Record).where(Record.deleted.is_(False))):
        for start, end in instances(row.data, lo, hi):
            yield row, start, end


def conflicts(db, data, skip=None, occurrence=None):
    start = datetime.fromisoformat(data["start"]).replace(tzinfo=zone(data["tz"]))
    end = datetime.fromisoformat(data["end"]).replace(tzinfo=start.tzinfo)
    if data["status"] != "Scheduled":
        return []
    horizon = max(start + timedelta(days=366), end) if data["repeat"] else end
    candidates = list(instances(data, start, horizon))
    found = set()
    for row, a, b in entries(db, start, horizon):
        if row.id == skip and (not occurrence or str(a.date()) == occurrence):
            continue
        if row.data["status"] == "Scheduled" and any(
            a < y and b > x for x, y in candidates
        ):
            found.add(row.data["title"])
    return sorted(found)


def change(db, row, data, scope, occurrence, force):
    original = row.data if row else {}
    split = bool(original.get("repeat") and scope != "all")
    if row and (row.conflict or original.get("readonly")):
        raise HTTPException(409, "Resolve this event in Google or sync settings first.")
    if split:
        if not occurrence:
            raise HTTPException(422, "Select an occurrence")
        d = date.fromisoformat(occurrence)
        lo = datetime.combine(d, datetime.min.time(), zone(original["tz"]))
        if not any(
            s.date() == d for s, _ in instances(original, lo, lo + timedelta(days=1))
        ):
            raise HTTPException(409, "This occurrence no longer exists")
        if scope == "one":
            row.data = dict(
                original,
                exclude=sorted(set(original.get("exclude", []) + [occurrence])),
            )
            if data:
                data.update(repeat="", until=None)
        else:
            if d == date.fromisoformat(original["start"][:10]):
                split = False
            else:
                row.data = dict(original, until=str(d - timedelta(days=1)))
                row.data.pop("rule", None)
                if data:
                    data["exclude"] = [
                        v for v in original.get("exclude", []) if v >= occurrence
                    ]
        row.dirty = True
    if data:
        if row and not split:
            for name in ("exclude", "rule", "googleException"):
                if name in original and (
                    name == "googleException"
                    or original.get("repeat") == data["repeat"]
                ):
                    data[name] = original[name]
            if original.get("rule") and data.get("until") != original.get("until"):
                data.pop("rule", None)
        if not force:
            clashes = conflicts(db, data, row.id if row and not split else None)
            if clashes:
                raise HTTPException(409, {"conflicts": clashes})
        if split or not row:
            row = Record()
            db.add(row)
        row.data = data
        row.dirty = True
    elif not split:
        row.deleted = True
        row.dirty = True
    db.flush()
    return row
