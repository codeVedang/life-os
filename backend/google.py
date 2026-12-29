"""Owner-authorized Google Calendar REST adapter. One selected owned calendar."""

import base64
import hashlib
import re
from urllib.parse import quote, urlencode

import httpx
from cryptography.fernet import Fernet
from fastapi import APIRouter
from fastapi.responses import RedirectResponse

from .core import (
    UTC,
    HTTPException,
    Record,
    Session,
    audit,
    datetime,
    get,
    iso,
    lock,
    now,
    os,
    put,
    secrets,
    select,
    zone,
)

api = APIRouter()
WEB_ORIGIN = "https://life-os-jet-two.vercel.app"
client = os.getenv("GOOGLE_CLIENT_ID")
secret = os.getenv("GOOGLE_CLIENT_SECRET")
redirect = os.getenv("GOOGLE_REDIRECT_URI") or (
    (os.getenv("RENDER_EXTERNAL_URL") or "http://localhost:8000").rstrip("/")
    + "/api/google/callback"
)
key = os.getenv("GOOGLE_TOKEN_KEY")
ready = bool(client and secret and key)
base = "https://www.googleapis.com/calendar/v3"
token_url = "https://oauth2.googleapis.com/token"
scope = "https://www.googleapis.com/auth/calendar.events.owned https://www.googleapis.com/auth/calendar.calendarlist.readonly"


def grant(**values):
    response = httpx.post(
        token_url,
        data=dict(client_id=client, client_secret=secret, **values),
        timeout=12,
    )
    if response.is_error:
        raise HTTPException(
            400, "Google authorization expired or failed. Reconnect in settings."
        )
    return response.json()


def access(config):
    refresh = Fernet(key).decrypt(config["token"].encode()).decode()
    return grant(grant_type="refresh_token", refresh_token=refresh)["access_token"]


@api.post("/google/start")
def authorize():
    if not ready:
        raise HTTPException(400, "Add Google OAuth settings first.")
    state = secrets.token_urlsafe(32)
    verifier = secrets.token_urlsafe(48)
    challenge = (
        base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
        .decode()
        .rstrip("=")
    )
    with lock, Session.begin() as db:
        put(
            db,
            "oauth",
            dict(state=state, verifier=verifier, expires=now().timestamp() + 600),
        )
    return {
        "url": "https://accounts.google.com/o/oauth2/v2/auth?"
        + urlencode(
            dict(
                client_id=client,
                redirect_uri=redirect,
                response_type="code",
                scope=scope,
                state=state,
                access_type="offline",
                prompt="consent",
                code_challenge=challenge,
                code_challenge_method="S256",
            )
        )
    }


def callback(state: str = "", code: str = ""):
    with lock, Session.begin() as db:
        expected = get(db, "oauth", {})
        if (
            not code
            or not state
            or expected.get("expires", 0) < now().timestamp()
            or not secrets.compare_digest(state, expected["state"])
        ):
            raise HTTPException(
                400, "Connection cancelled or expired. Try again from settings."
            )
        put(db, "oauth", {})
    auth = grant(
        grant_type="authorization_code",
        code=code,
        redirect_uri=redirect,
        code_verifier=expected["verifier"],
    )
    if "refresh_token" not in auth or not set(scope.split()) <= set(
        auth.get("scope", "").split()
    ):
        raise HTTPException(
            400, "Google did not grant the requested calendar permissions."
        )
    choices = []
    params = {"minAccessRole": "owner"}
    while True:
        page = (
            httpx.get(
                base + "/users/me/calendarList",
                params=params,
                headers={"Authorization": "Bearer " + auth["access_token"]},
            )
            .raise_for_status()
            .json()
        )
        choices.extend(
            dict(id=c["id"], name=c.get("summary", c["id"]))
            for c in page["items"]
            if c["accessRole"] == "owner"
        )
        if not page.get("nextPageToken"):
            break
        params["pageToken"] = page["nextPageToken"]
    with lock, Session.begin() as db:
        put(
            db,
            "google",
            dict(
                token=Fernet(key).encrypt(auth["refresh_token"].encode()).decode(),
                choices=choices,
            ),
        )
        audit(db, "Authorized Google. Awaiting calendar selection")
    return RedirectResponse(
        (WEB_ORIGIN if os.getenv("LIFE_FIREBASE") == "1" else "")
        + "/?google=connected"
    )


@api.post("/google/select")
def choose(calendar: str):
    with lock, Session.begin() as db:
        config = get(db, "google", {})
        if calendar not in [c["id"] for c in config.get("choices", [])]:
            raise HTTPException(422, "Choose an owned calendar")
        linked = get(db, "linked", {}).get("id")
        if linked and linked != calendar:
            raise HTTPException(
                409,
                "Reconnect the originally linked calendar to keep accounts separate.",
            )
        put(db, "linked", dict(id=calendar))
        put(db, "google", dict(config, calendar=calendar))
        audit(db, "Enabled two-way sync")
    return {"ok": True}


@api.post("/google/disconnect")
def disconnect():
    with lock, Session.begin() as db:
        old = get(db, "google", {})
        put(db, "google", {})
        put(db, "oauth", {})
        audit(db, "Disconnected Google")
    revoked = False
    if old.get("token"):
        try:
            revoked = httpx.post(
                "https://oauth2.googleapis.com/revoke",
                data={"token": Fernet(key).decrypt(old["token"].encode()).decode()},
            ).is_success
        except Exception:
            pass
    return {"revoked": revoked}


def read_event(item, default_zone):
    a, b = item["start"], item["end"]
    tz = a.get("timeZone") or default_zone

    def local(v):
        if "date" in v:
            return v["date"] + "T00:00:00"
        return iso(
            datetime.fromisoformat(v["dateTime"])
            .astimezone(zone(tz))
            .replace(tzinfo=None)
        )

    rec = item.get("recurrence", [])
    rule = next((r[6:] for r in rec if r.startswith("RRULE:")), "")
    freq = re.search(r"FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)", rule)
    until = None
    bound = re.search(r"(?:^|;)UNTIL=([^;]+)", rule)
    if bound:
        limit = datetime.fromisoformat(bound[1])
        until = str((limit.astimezone(zone(tz)) if limit.tzinfo else limit).date())
        if "date" in a and not limit.tzinfo:
            rule = rule.replace(";UNTIL=" + bound[1], "")
    excluded = []
    for r in rec:
        if r.startswith("EXDATE"):
            for t in r.split(":")[-1].split(","):
                dt = datetime.fromisoformat(t)
                excluded.append(
                    str((dt.astimezone(zone(tz)) if dt.tzinfo else dt).date())
                )
    meta = item.get("extendedProperties", {}).get("private", {})
    reminders = sorted(
        {
            r["minutes"]
            for r in item.get("reminders", {}).get("overrides", [])
            if "minutes" in r
        }
    )
    # Unsupported schedules stay visible as read-only instead of being rewritten.
    unsafe = bool(
        rec
        and (
            not freq
            or any(not r.startswith(("RRULE:", "EXDATE")) for r in rec)
            or sum(r.startswith("RRULE:") for r in rec) > 1
        )
    )
    complex_rule = (
        any(
            part.split("=")[0] not in ("FREQ", "UNTIL", "WKST", "INTERVAL")
            or (part.startswith("INTERVAL=") and part != "INTERVAL=1")
            for part in rule.split(";")
        )
        if rule
        else False
    )
    if rule and not unsafe:
        from dateutil.rrule import rrulestr

        try:
            rrulestr(
                rule, dtstart=datetime.fromisoformat(local(a)).replace(tzinfo=zone(tz))
            )
        except ValueError:
            unsafe = True
    return dict(
        title=item.get("summary") or "Busy",
        start=local(a),
        end=local(b),
        tz=tz,
        allDay="date" in a,
        notes=item.get("description", ""),
        place=item.get("location", ""),
        cat=meta.get("lifeCat", "Other"),
        kind=meta.get("lifeKind", "Event"),
        status=meta.get("lifeStatus", "Scheduled"),
        reminders=reminders,
        repeat=freq[1] if freq and not unsafe else "",
        until=until,
        exclude=excluded,
        rule=rule if complex_rule and not unsafe else "",
        readonly=unsafe
        or complex_rule
        or bool(item.get("attendees"))
        or item.get("eventType", "default") != "default",
        googleException=item.get("recurringEventId"),
    )


def write_event(data):
    tz = zone(data["tz"])

    def stamp(s):
        if data["allDay"]:
            return {"date": s[:10]}
        return dict(
            dateTime=datetime.fromisoformat(s).replace(tzinfo=tz).isoformat(),
            timeZone=data["tz"],
        )

    rec = []
    if data["repeat"]:
        rule = data.get("rule") or "FREQ=" + data["repeat"]
        if data.get("until") and not data.get("rule"):
            end = datetime.fromisoformat(data["until"] + "T23:59:59").replace(tzinfo=tz)
            rule += ";UNTIL=" + (
                end.strftime("%Y%m%d")
                if data["allDay"]
                else end.astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")
            )
        rec.append("RRULE:" + rule)
        for d in data.get("exclude", []):
            dt = datetime.fromisoformat(d + data["start"][10:]).replace(tzinfo=tz)
            rec.append(
                "EXDATE;VALUE=DATE:" + dt.strftime("%Y%m%d")
                if data["allDay"]
                else "EXDATE:" + dt.astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")
            )
    body = dict(
        summary=data["title"],
        description=data["notes"],
        location=data["place"],
        start=stamp(data["start"]),
        end=stamp(data["end"]),
        transparency="opaque" if data["status"] == "Scheduled" else "transparent",
        reminders=dict(
            useDefault=False,
            overrides=[dict(method="popup", minutes=m) for m in data["reminders"]],
        ),
        extendedProperties=dict(
            private=dict(
                lifeCat=data["cat"], lifeKind=data["kind"], lifeStatus=data["status"]
            )
        ),
    )
    if not data.get("googleException"):
        body["recurrence"] = rec
    return body


def ingest(db, item, tz):
    remote = item["id"]
    row = db.scalar(select(Record).where(Record.remote == remote))
    if not row and re.fullmatch(r"life[a-f0-9]{32}", remote):
        row = db.get(Record, remote[4:])
    if row and row.etag and row.etag == item.get("etag"):
        return
    deleted = item.get("status") == "cancelled"
    if deleted and not row:
        return
    if not row:
        row = Record(remote=remote, dirty=False)
        db.add(row)
    payload = {} if deleted else read_event(item, tz)
    if row.dirty and not (deleted and row.deleted):
        row.conflict = dict(data=payload, deleted=deleted, etag=item.get("etag"))
    else:
        row.deleted = deleted
        if not deleted:
            row.data = payload
        row.etag = item.get("etag")
        row.dirty = False
    row.remote = remote
    audit(
        db,
        "Conflict"
        if row.conflict
        else ("Imported deletion" if deleted else "Imported update"),
        remote,
    )


def exchange(db, config, c):
    url = base + "/calendars/" + quote(config["calendar"], safe="") + "/events"
    params = dict(maxResults=1000, showDeleted="true", singleEvents="false")
    if config.get("cursor"):
        params["syncToken"] = config["cursor"]
    seen = set()
    exceptions = []
    while True:
        response = c.get(url, params=params)
        if response.status_code == 410 and "syncToken" in params:
            db.rollback()
            return exchange(db, dict(config, cursor=None), c)
        page = response.raise_for_status().json()
        for item in page.get("items", []):
            seen.add(item["id"])
            ingest(db, item, page.get("timeZone", "UTC"))
            if item.get("recurringEventId") and item.get("originalStartTime"):
                exceptions.append(item)
        if not page.get("nextPageToken"):
            break
        params["pageToken"] = page["nextPageToken"]
    if not config.get("cursor"):
        for row in db.scalars(
            select(Record).where(Record.remote.is_not(None), Record.deleted.is_(False))
        ):
            if row.remote not in seen:
                ingest(db, dict(id=row.remote, status="cancelled"), "UTC")
    for item in exceptions:
        parent = db.scalar(
            select(Record).where(Record.remote == item["recurringEventId"])
        )
        if parent:
            t = item["originalStartTime"]
            d = t.get("date") or str(
                datetime.fromisoformat(t["dateTime"])
                .astimezone(zone(parent.data["tz"]))
                .date()
            )
            parent.data = dict(
                parent.data, exclude=sorted(set(parent.data.get("exclude", []) + [d]))
            )
    put(
        db,
        "google",
        dict(config, cursor=page["nextSyncToken"], last=now().isoformat(), error=""),
    )
    db.commit()
    for row in db.scalars(select(Record).where(Record.dirty.is_(True))):
        if row.conflict or row.data.get("readonly"):
            continue
        path = url + "/" + quote(row.remote or "", safe="")
        headers = {"If-Match": row.etag} if row.etag else {}
        if row.deleted:
            if row.remote:
                res = c.delete(path, headers=headers)
                if res.status_code not in (404, 410):
                    res.raise_for_status()
        else:
            body = write_event(row.data)
            if row.remote:
                res = c.patch(path, json=body, headers=headers)
            else:
                res = c.post(url, json=dict(body, id="life" + row.id))
            item = res.raise_for_status().json()
            row.remote, row.etag = item["id"], item["etag"]
        row.dirty = False
        audit(db, "Exported deletion" if row.deleted else "Exported change", row.id)
        db.commit()


def sync():
    with lock, Session() as db:
        config = get(db, "google", {})
        if not config.get("calendar"):
            return
        try:
            with httpx.Client(
                headers={"Authorization": "Bearer " + access(config)}, timeout=12
            ) as c:
                exchange(db, config, c)
        except Exception as exc:
            db.rollback()
            code = (
                exc.response.status_code
                if isinstance(exc, httpx.HTTPStatusError)
                else type(exc).__name__
            )
            put(
                db,
                "google",
                dict(
                    get(db, "google"),
                    error=f"Sync interrupted ({code}). Changes retained. Retrying automatically.",
                ),
            )
            audit(db, "Sync error " + str(code))
            db.commit()
