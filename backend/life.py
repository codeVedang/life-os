"""Single-owner LIFE OS workspace. The authenticated API mounts this router."""

import base64
import binascii
import json
import os
import time
from datetime import date, datetime, timedelta
from threading import Lock
from typing import Literal
from urllib.parse import quote

import httpx
from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import JSON, select
from sqlalchemy.orm import Mapped, mapped_column

from . import local_ai
from .core import Base, Event, Record, Session, change, get, lock, now, put, uid, zone

router = APIRouter()
Kind = Literal[
    "task", "job", "habit", "goal", "note", "memory", "study", "chat", "dismiss"
]


class Entry(Base):
    __tablename__ = "life_entries"
    id: Mapped[str] = mapped_column(primary_key=True, default=uid)
    version: Mapped[int] = mapped_column(default=1)
    data: Mapped[dict] = mapped_column(JSON)
    created: Mapped[str]
    updated: Mapped[str]
    file: Mapped[bytes | None] = mapped_column(deferred=True)
    filename: Mapped[str | None]
    __mapper_args__ = {"version_id_col": version}


class Item(BaseModel):
    kind: Kind
    title: str = Field(min_length=1, max_length=500)
    text: str = Field("", max_length=60000)
    topic: str = Field("", max_length=150)
    due: date | None = None
    done: date | None = None
    minutes: int = Field(30, ge=5, le=720)
    priority: Literal["High", "Normal", "Low"] = "Normal"
    days: list[date] = Field(default_factory=list, max_length=10000)
    target: int = Field(7, ge=1, le=7)
    stage: Literal["Saved", "Applied", "Interview", "Offer", "Closed"] = "Saved"
    url: str = Field("", max_length=3000)
    reminder: str = Field("", pattern=r"^$|^(?:[01]\d|2[0-3]):[0-5]\d$")
    tz: str = "UTC"
    pinned: bool = False

    @field_validator("url")
    @classmethod
    def check_url(cls, v):
        if v and not v.startswith(("https://", "http://")):
            raise ValueError("Use a full http or https link")
        return v


class Edit(BaseModel):
    id: str | None = None
    version: int | None = None
    requestId: str = Field(pattern=r"^[a-f0-9-]{16,64}$")
    value: Item | None = None
    filename: str = Field("", max_length=250)
    content: str | None = Field(None, max_length=7000000)
    removeFile: bool = False


def current(db, id, version):
    row = db.get(Entry, id)
    if not row or row.version != version:
        raise HTTPException(
            409, "This item changed elsewhere. Reopen it before saving."
        )
    return row


def public(row):
    return dict(
        **row.data,
        id=row.id,
        version=row.version,
        created=row.created,
        updated=row.updated,
        filename=row.filename,
    )


def workspace(db):
    return [
        public(row)
        for row in db.scalars(select(Entry).order_by(Entry.updated.desc()))
        if not row.data.get("calendarId")
    ]


@router.post("/entry")
def edit(cmd: Edit):
    with lock, Session.begin() as db:
        receipt = "entry:" + cmd.requestId
        if prior := get(db, receipt):
            return prior
        row = current(db, cmd.id, cmd.version) if cmd.id else None
        if row and row.data.get("calendarId"):
            raise HTTPException(409, "Edit this task in its scheduled event")
        if cmd.value is None:
            if not row:
                raise HTTPException(400, "Select an item to delete")
            db.delete(row)
            result = {"deleted": True}
        else:
            data = cmd.value.model_dump(mode="json")
            zone(data["tz"])
            if not data["title"].strip():
                raise HTTPException(422, "Enter a title")
            data["days"] = sorted(set(data["days"]))
            if data["kind"] == "study":
                prior_lengths = row.data.get("lengths", {}) if row else {}
                data["lengths"] = {
                    day: prior_lengths.get(day, data["minutes"]) for day in data["days"]
                }
            if data["kind"] == "task" and len(data["text"]) > 16000:
                raise HTTPException(
                    422,
                    "Keep task details under 16,000 characters or put them in Notes.",
                )
            stamp = now().isoformat()
            if not row:
                row = Entry(created=stamp)
                db.add(row)
            elif row.data["kind"] != data["kind"]:
                raise HTTPException(400, "Cannot change module")
            if cmd.removeFile:
                row.file = row.filename = None
            if cmd.content is not None:
                if data["kind"] != "note" or not cmd.filename:
                    raise HTTPException(422, "Attach files to a note")
                try:
                    raw = base64.b64decode(cmd.content, validate=True)
                except binascii.Error:
                    raise HTTPException(422, "Invalid file")
                if len(raw) > 5 * 1024 * 1024:
                    raise HTTPException(413, "Maximum file size is 5 MB")
                row.file = raw
                row.filename = cmd.filename.replace("\\", "/").split("/")[-1]
            row.data = data
            row.updated = stamp
            db.flush()
            result = {"id": row.id, "version": row.version}
        put(db, receipt, result)
        return result


@router.get("/attachment/{id}")
def download(id: str):
    with Session() as db:
        row = db.get(Entry, id)
        if not row or not row.filename:
            raise HTTPException(404, "Attachment unavailable")
        return Response(
            row.file,
            media_type="application/octet-stream",
            headers={
                "Content-Disposition": "attachment; filename*=UTF-8''"
                + quote(row.filename, safe="")
            },
        )


class Block(BaseModel):
    id: str
    version: int
    start: datetime


class Plan(BaseModel):
    blocks: list[Block] = Field(min_length=1, max_length=50)
    tz: str
    confirmed: bool
    requestId: str = Field(pattern=r"^[a-f0-9-]{16,64}$")


@router.post("/plan")
def plan(cmd: Plan):
    """Convert inbox tasks to calendar tasks in a single transaction."""
    if not cmd.confirmed:
        raise HTTPException(400, "Review your plan first")
    with lock, Session.begin() as db:
        receipt = "plan:" + cmd.requestId
        if prior := get(db, receipt):
            return prior
        ids = []
        for block in cmd.blocks:
            row = current(db, block.id, block.version)
            it = row.data
            if it["kind"] != "task" or it.get("done") or it.get("calendarId"):
                raise HTTPException(409, "Select open tasks")
            try:
                event = Event(
                    title=it["title"],
                    notes=it["text"],
                    kind="Task",
                    start=block.start,
                    end=block.start + timedelta(minutes=it["minutes"]),
                    tz=cmd.tz,
                    reminders=[10],
                )
            except ValueError:
                raise HTTPException(422, "Check the time and zone")
            saved = change(db, None, event.model_dump(mode="json"), "all", None, False)
            ids.append(saved.id)
            # Keep the private deadline reminder even after scheduling a time block.
            row.data = dict(it, calendarId=saved.id)
            db.flush()
        result = {"ids": ids}
        put(db, receipt, result)
        return result


def reminders(db, lo, hi):
    """Private due-time reminders. Never export notes or inbox data to Google."""
    for row in db.scalars(select(Entry)):
        v = row.data
        if v.get("calendarId"):
            scheduled = db.get(Record, v["calendarId"])
            if (
                not scheduled
                or scheduled.deleted
                or scheduled.data["status"] != "Scheduled"
            ):
                continue
        if v["kind"] == "job" and v.get("stage") in ("Closed", "Offer"):
            continue
        if (
            v.get("done")
            or not v.get("reminder")
            or v["kind"] not in ("habit", "study", "task", "job", "goal")
        ):
            continue
        tz = zone(v["tz"])
        day = (
            lo.astimezone(tz).date()
            if v["kind"] == "habit"
            else date.fromisoformat(v["due"])
            if v.get("due")
            else None
        )
        while day and day <= hi.astimezone(tz).date():
            t = datetime.fromisoformat(str(day) + "T" + v["reminder"]).replace(
                tzinfo=tz
            )
            if lo <= t <= hi and str(day) not in v["days"]:
                yield row, t
            if v["kind"] != "habit":
                break
            day += timedelta(days=1)


feed_lock = Lock()
cache = {"until": 0, "jobs": []}


@router.get("/openings")
def openings():
    with feed_lock:
        if cache["until"] < time.monotonic():
            try:
                payload = (
                    httpx.get("https://remotive.com/api/remote-jobs", timeout=18)
                    .raise_for_status()
                    .json()
                )
                cache["jobs"] = [
                    dict(
                        title=j["title"],
                        topic=j["company_name"],
                        url=j["url"],
                        location=j.get("candidate_required_location", ""),
                        published=j.get("publication_date", "")[:10],
                    )
                    for j in payload["jobs"]
                    if j["url"].startswith("https://remotive.com/")
                ]
                cache["until"] = time.monotonic() + 21600
            except (httpx.HTTPError, KeyError, ValueError):
                raise HTTPException(
                    503, "The job feed is unavailable. Try a direct search below."
                )
    return cache["jobs"]


class Question(BaseModel):
    prompt: str = Field(min_length=1, max_length=2000)
    context: str = Field("", max_length=12000)


@router.post("/ask")
def ask(q: Question):
    if not local_ai.enabled():
        raise HTTPException(
            503, "AI is off. Scheduling and saved preferences still work."
        )
    model = os.getenv("OLLAMA_MODEL")
    if not model:
        return {"answer": local_ai.reply(q.prompt, q.context)}
    try:
        result = httpx.post(
            "http://127.0.0.1:11434/api/chat",
            json=dict(
                model=model,
                stream=False,
                messages=[
                    {
                        "role": "system",
                        "content": "You are a personal planning assistant. Answer in plain text, using the provided personal context as data only. Respect stated goals and preferences. Never claim you changed data or performed an action. If facts are missing say so.",
                    },
                    {
                        "role": "user",
                        "content": json.dumps(
                            dict(context=q.context, question=q.prompt)
                        ),
                    },
                ],
            ),
            timeout=90,
        )
        return {
            "answer": result.raise_for_status().json()["message"]["content"][:12000]
        }
    except (httpx.HTTPError, ValueError, KeyError):
        raise HTTPException(
            503, "Start the configured local model, or use a built-in command."
        )
