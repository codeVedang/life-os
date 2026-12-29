import asyncio
import json
import logging
import re
import time
from contextlib import asynccontextmanager
from typing import Literal
from urllib.parse import urlparse

import httpx
from fastapi import APIRouter, Depends, FastAPI, Request, Response
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm.exc import StaleDataError

from . import google, life, voice, firebase_store
from .core import firebase_mode, firestore_enabled, workspace
from .core import (
    UTC,
    Base,
    BaseModel,
    Event,
    Field,
    HTTPException,
    Log,
    Record,
    Session,
    Setting,
    audit,
    change,
    date,
    datetime,
    engine,
    entries,
    get,
    iso,
    lock,
    now,
    os,
    put,
    secrets,
    select,
    timedelta,
    zone,
)


def notify():
    from pywebpush import webpush

    stamp = now()
    with Session() as db:
        devices = list(db.scalars(select(Setting).where(Setting.key.like("device:%"))))
        if not devices:
            return
        since = stamp - timedelta(minutes=6)
        deliveries = [
            (row, start, row.data["reminders"])
            for row, start, _ in entries(db, since, stamp + timedelta(days=29))
            if row.data["status"] == "Scheduled"
        ]
        deliveries.extend((row, t, [0]) for row, t in life.reminders(db, since, stamp))
        for row, start, offsets in deliveries:
            for m in offsets:
                due = start.astimezone(UTC) - timedelta(minutes=m)
                if not stamp - timedelta(minutes=5) < due <= stamp:
                    continue
                for device in devices:
                    tag = f"{row.id}:{due.isoformat()}"
                    if tag in device.value["sent"]:
                        continue
                    target = device.value["target"]
                    msg = {
                        "title": "LIFE OS",
                        "body": row.data["title"]
                        + " · "
                        + start.strftime("%d %b %H:%M %Z"),
                    }
                    try:
                        if "fcm" in target:
                            firebase_store.send_push(target["fcm"], msg, tag)
                        elif "expo" in target:
                            receipt = (
                                httpx.post(
                                    "https://exp.host/--/api/v2/push/send",
                                    json=dict(msg, to=target["expo"], sound="default"),
                                )
                                .raise_for_status()
                                .json()
                            )
                            if receipt["data"]["status"] != "ok":
                                raise ValueError("Expo declined")
                        else:
                            webpush(
                                subscription_info=target,
                                data=json.dumps(dict(msg, tag=tag)),
                                ttl=300,
                                timeout=8,
                                vapid_private_key=os.environ["VAPID_PRIVATE_KEY"],
                                vapid_claims={"sub": os.environ["VAPID_SUBJECT"]},
                            )
                        device.value = dict(
                            target=target, sent=device.value["sent"][-199:] + [tag]
                        )
                    except Exception:
                        logging.warning(
                            "Reminder delivery failed. Will retry during grace period."
                        )
                    db.commit()


def workspaces():
    if firebase_mode:
        return (firebase_store.store, *firebase_store.members.values())
    return (firebase_store.store,)


async def worker(fn, seconds, active):
    workspace.set(active)
    while True:
        try:
            if firestore_enabled and active.failed:
                return
            await asyncio.to_thread(fn)
        except Exception as err:
            logging.error("Worker %s failed (%s)", fn.__name__, type(err).__name__)
        await asyncio.sleep(seconds)


@asynccontextmanager
async def lifespan(app):
    Base.metadata.create_all(engine)
    if firestore_enabled:
        await asyncio.to_thread(firebase_store.start)
    jobs = [
        asyncio.create_task(worker(fn, seconds, active))
        for active in workspaces()
        for fn, seconds in [(google.sync, 180), (notify, 25)]
    ]
    yield
    for job in jobs:
        job.cancel()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
sessions = {}
if firebase_mode:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            google.WEB_ORIGIN,
            "https://lifeos-d0e7a.web.app",
            "https://lifeos-d0e7a.firebaseapp.com",
        ],
        allow_headers=["Authorization", "Content-Type", "X-Life", "X-Voice-Consent"],
        allow_methods=["GET", "POST"],
    )


def identify(request: Request):
    if firebase_mode:
        bearer = request.headers.get("authorization", "")
        if not bearer.startswith("Bearer "):
            raise HTTPException(401, "Sign in with Google.")
        return firebase_store.verify_owner(bearer[7:])
    if firestore_enabled and (
        firebase_store.store is None or firebase_store.store.failed
    ):
        raise HTTPException(503, "Firestore needs to reconnect.")
    token = request.cookies.get("life", "")
    if sessions.get(token, 0) < time.time():
        raise HTTPException(401, "Unlock your calendar")
    if request.method != "GET" and request.headers.get("x-life") != "calendar":
        raise HTTPException(403, "Only the calendar can change events")


async def authenticated(request: Request):
    active = await asyncio.to_thread(identify, request)
    token = workspace.set(active)
    try:
        yield
    finally:
        workspace.reset(token)


@app.middleware("http")
async def privacy(request: Request, call_next):
    res = await call_next(request)
    if request.url.path.startswith("/api"):
        res.headers["Cache-Control"] = "no-store"
    res.headers.update(
        {
            "X-Frame-Options": "DENY",
            "Referrer-Policy": "no-referrer",
            "X-Content-Type-Options": "nosniff",
        }
    )
    return res


@app.exception_handler(StaleDataError)
async def stale(request, exc):
    from fastapi.responses import JSONResponse

    return JSONResponse(
        {"detail": "Changed on another device. Refresh and try again."}, 409
    )


@app.post("/api/login")
def login(body: dict, response: Response, request: Request):
    if firebase_mode:
        raise HTTPException(403, "Use Google sign-in.")
    identity = body.get("idToken")
    if (
        request.headers.get("x-life") != "calendar"
        or not isinstance(identity, str)
        or not 1 <= len(identity) <= 16384
    ):
        raise HTTPException(401, "Sign in with Google.")
    firebase_store.verify_local_owner(identity)
    sessions.pop(request.cookies.get("life"), None)
    for k in list(sessions):
        if sessions[k] < time.time():
            sessions.pop(k, None)
    token = secrets.token_urlsafe(32)
    sessions[token] = time.time() + 86400 * 30
    response.set_cookie(
        "life",
        token,
        max_age=86400 * 30,
        httponly=True,
        samesite="strict",
        secure=request.url.scheme == "https",
    )
    return {"ok": True}


@app.get("/api/google/callback")
def calendar_callback(state: str = "", code: str = ""):
    if not firebase_mode:
        return google.callback(state, code)
    # The OAuth redirect carries no Firebase token. Match only the stored nonce.
    for active in workspaces():
        if active.failed:
            continue
        token = workspace.set(active)
        try:
            with Session() as db:
                expected = get(db, "oauth", {}).get("state", "")
            if state and state.isascii() and secrets.compare_digest(state, expected):
                return google.callback(state, code)
        finally:
            workspace.reset(token)
    raise HTTPException(400, "Connection cancelled or expired.")


api = APIRouter(prefix="/api", dependencies=[Depends(authenticated)])
api.include_router(google.api)
api.include_router(life.router)
api.include_router(voice.router)


@api.post("/logout")
def logout(request: Request, response: Response):
    sessions.pop(request.cookies.get("life"), None)
    response.delete_cookie("life")
    return {"ok": True}


@api.get("/calendar")
def calendar(anchor: date, tz: str):
    dest = zone(tz)
    base = datetime.combine(anchor, datetime.min.time(), dest)
    lo = base - timedelta(days=200)
    hi = base + timedelta(days=400)
    with Session() as db:
        events = []
        scheduled = {
            i.data["calendarId"]: life.public(i)
            for i in db.scalars(select(life.Entry))
            if i.data.get("calendarId")
        }
        for row, a, b in entries(db, lo, hi):
            d = row.data
            start, end = (
                (a, b) if d["allDay"] else (a.astimezone(dest), b.astimezone(dest))
            )
            events.append(
                dict(
                    **d,
                    id=row.id,
                    version=row.version,
                    linked=bool(row.remote),
                    taskInfo=scheduled.get(row.id),
                    occurrence=str(a.date()),
                    localStart=iso(a)[:16],
                    localEnd=iso(b)[:16],
                    display=iso(start)[:16],
                    finish=iso(end)[:16],
                    epoch=int(a.timestamp()),
                    endEpoch=int(b.timestamp()),
                )
            )
        cfg = get(db, "google", {})
        issues = [
            dict(
                id=r.id,
                title=r.data["title"],
                deleted=r.deleted,
                version=r.version,
                remote=r.conflict["data"].get("title", "Deleted on Google"),
            )
            for r in db.scalars(select(Record))
            if r.conflict
        ]
        return dict(
            items=life.workspace(db),
            # The calendar viewport is limited. Keep all one-off task dates for reports.
            taskHistory=[
                dict(
                    day=str(
                        datetime.fromisoformat(r.data["start"])
                        .replace(tzinfo=zone(r.data["tz"]))
                        .astimezone(dest)
                        .date()
                    ),
                    done=r.data["status"] == "Completed",
                )
                for r in db.scalars(select(Record).where(Record.deleted.is_(False)))
                if r.data.get("kind") == "Task"
                and r.data["status"] != "Cancelled"
                and not r.data.get("repeat")
                and not r.data.get("rule")
            ],
            alerts=[
                dict(
                    id=r.id,
                    title=r.data["title"],
                    epoch=int(t.timestamp()),
                    display=iso(t.astimezone(dest))[:16],
                    reminders=[0],
                    status="Scheduled",
                )
                for r, t in life.reminders(
                    db, now() - timedelta(minutes=6), now() + timedelta(days=61)
                )
            ],
            events=sorted(events, key=lambda e: e["display"]),
            issues=issues,
            google=dict(
                ready=google.ready,
                connected=bool(cfg.get("token")),
                **{k: v for k, v in cfg.items() if k != "token" and k != "cursor"},
            ),
            vapid=os.getenv("VAPID_PUBLIC_KEY"),
            fcm=os.getenv("FIREBASE_VAPID_PUBLIC_KEY") if firebase_mode else None,
            model=life.local_ai.enabled() and bool(os.getenv("OLLAMA_MODEL")),
            offline=life.local_ai.available(),
            cloud=voice.configured(),
        )


class Mutation(BaseModel):
    taskInfo: dict | None = None
    id: str | None = None
    version: int | None = None
    event: Event | None = None
    occurrence: date | None = None
    scope: Literal["one", "future", "all"] = "all"
    confirmed: bool = False
    force: bool = False
    assistant: bool = False
    requestId: str = Field(pattern=r"^[a-f0-9-]{16,64}$")


@api.post("/change")
def save(cmd: Mutation):
    if not cmd.confirmed:
        raise HTTPException(400, "Confirmation required")
    with lock, Session.begin() as db:
        receipt = "change:" + cmd.requestId
        if saved := get(db, receipt):
            return saved
        row = db.get(Record, cmd.id) if cmd.id else None
        if cmd.id and (not row or row.deleted or row.version != cmd.version):
            raise HTTPException(
                409,
                "This event changed. Close the editor and reopen the latest version.",
            )
        if not row and not cmd.event:
            raise HTTPException(422, "Missing event")
        event = cmd.event.model_dump(mode="json") if cmd.event else None
        saved = change(
            db,
            row,
            event,
            cmd.scope,
            str(cmd.occurrence) if cmd.occurrence else None,
            cmd.force and not cmd.assistant,
        )
        if row and cmd.taskInfo and event and saved.id == row.id:
            info = cmd.taskInfo
            task = life.current(db, info.get("id"), info.get("version"))
            if task.data.get("calendarId") != saved.id:
                raise HTTPException(409, "Task link changed")
            try:
                updated = life.Item.model_validate(
                    dict(
                        task.data,
                        title=event["title"],
                        text=event["notes"],
                        priority=info["priority"],
                        due=info.get("due") or None,
                        reminder=info.get("reminder", ""),
                    )
                )
            except (ValueError, KeyError):
                raise HTTPException(422, "Check the task date and priority")
            task.data = dict(updated.model_dump(mode="json"), calendarId=saved.id)
            task.updated = now().isoformat()
        result = dict(id=saved.id, version=saved.version)
        put(db, receipt, result)
        return result


@api.post("/resolve")
def resolve(id: str, version: int, keep: Literal["local", "google"]):
    with lock, Session.begin() as db:
        row = db.get(Record, id)
        if not row or not row.conflict or row.version != version:
            raise HTTPException(409, "Refresh first")
        remote = row.conflict
        if keep == "google":
            row.data = remote["data"] or row.data
            row.deleted = remote["deleted"]
            row.dirty = False
        elif remote["deleted"]:
            row.remote = None
            # A previously deleted Google ID cannot be reused.
            if not row.deleted:
                db.add(Record(data=row.data))
            row.deleted = True
            row.dirty = False
        row.etag = remote["etag"]
        row.conflict = None
        audit(db, "Resolved with " + keep, id)
    return {"ok": True}


@api.get("/history")
def history():
    with Session() as db:
        return [
            dict(stamp=r.stamp, action=r.action, event=r.event)
            for r in db.scalars(select(Log).order_by(Log.id.desc()).limit(50))
        ]


@api.post("/google/sync")
def sync():
    google.sync()
    return {"ok": True}


@api.post("/device")
def device(body: dict):
    import hashlib

    target = body.get("target", {})
    if "fcm" in target:
        if (
            not firebase_mode
            or not isinstance(target["fcm"], str)
            or not re.fullmatch(r"[A-Za-z0-9_:.\-]{30,4096}", target["fcm"])
        ):
            raise HTTPException(422, "Invalid Firebase token")
        target = {"fcm": target["fcm"]}
    elif "expo" in target:
        if not re.fullmatch(r"(?:Expo|Exponent)PushToken\[[\w-]+\]", target["expo"]):
            raise HTTPException(422, "Invalid notification device")
    else:
        url = urlparse(target.get("endpoint", ""))
        if url.scheme != "https" or url.hostname not in (
            "fcm.googleapis.com",
            "updates.push.services.mozilla.com",
            "web.push.apple.com",
            "wns2-bl2p.notify.windows.com",
        ):
            raise HTTPException(422, "Unsupported push service")
    key = (
        "device:"
        + hashlib.sha256(json.dumps(target, sort_keys=True).encode()).hexdigest()
    )
    with Session.begin() as db:
        if body.get("remove"):
            if d := db.get(Setting, key):
                db.delete(d)
        elif not get(db, key):
            put(db, key, dict(target=target, sent=[]))
    return {"ok": True}


@api.post("/interpret")
def interpret(body: dict):
    if not life.local_ai.enabled() or not os.getenv("OLLAMA_MODEL"):
        raise HTTPException(400, "Local model is disabled")
    try:
        prompt = (
            "Rewrite as one concise English command beginning with Schedule, Move, Find free time for, "
            "Remind me about, or Show. Keep dates and times. No commentary. Input: "
            + str(body["text"])[:400]
        )
        r = httpx.post(
            "http://127.0.0.1:11434/api/generate",
            json=dict(model=os.environ["OLLAMA_MODEL"], stream=False, prompt=prompt),
            timeout=35,
        )
        return {"text": r.raise_for_status().json()["response"][:500]}
    except Exception:
        raise HTTPException(503, "Local model unavailable. Try a direct command.")


app.include_router(api)
if not firebase_mode:
    app.mount(
        "/", StaticFiles(directory="web/out", html=True, check_dir=False), name="web"
    )
