import os
import tempfile
import uuid
from unittest.mock import patch

temp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
os.environ.update(
    LIFE_FIREBASE="0",
    LIFE_LOCAL_FIRESTORE="0",
    DATA_DIR=temp.name,
    DATABASE_URL="",
    FIREBASE_OWNER_EMAIL="owner@example.com",
    FIREBASE_OWNER_UID="",
    GOOGLE_CLIENT_ID="",
    GOOGLE_CLIENT_SECRET="",
)
import httpx
import pytest
from fastapi.testclient import TestClient

from backend.core import Record, Session, get, now, put, select, timedelta
from backend.google import exchange, read_event, write_event
from backend.main import app, notify


@pytest.fixture
def client():
    with TestClient(app, headers={"x-life": "calendar"}) as c:
        assert c.get("/api/calendar?anchor=2026-03-08&tz=UTC").status_code == 401
        assert c.post("/api/login", json={"key": "old-key"}).status_code == 401
        with patch("google.oauth2.id_token.verify_firebase_token") as verify:
            claims = dict(
                iss="https://securetoken.google.com/lifeos-d0e7a",
                sub="owner",
                email_verified=True,
                email="owner@example.com",
                firebase={"sign_in_provider": "google.com"},
            )
            for bad in [
                dict(claims, email="other@example.com"),
                dict(claims, email_verified=False),
                dict(claims, iss="other"),
                dict(claims, firebase={}),
            ]:
                verify.return_value = bad
                assert c.post("/api/login", json={"idToken": "fake"}).status_code == 403
            verify.return_value = claims
            assert c.post("/api/login", json={"idToken": "fake"}).is_success
            assert verify.call_args.kwargs["audience"] == "lifeos-d0e7a"
        yield c


def test_no_local_inference(client, monkeypatch):
    monkeypatch.delenv("ENABLE_LOCAL_AI", raising=False)
    monkeypatch.setenv("OLLAMA_MODEL", "unused")
    with (
        patch("backend.life.local_ai.reply") as model,
        patch("backend.main.httpx.post") as post,
    ):
        snapshot = client.get("/api/calendar?anchor=2026-03-08&tz=UTC").json()
        assert not snapshot["offline"] and not snapshot["model"]
        assert client.post("/api/ask", json={"prompt": "Hello"}).status_code == 503
        assert client.post("/api/interpret", json={"text": "Hello"}).status_code == 400
        model.assert_not_called()
        post.assert_not_called()


def mutate(c, evt, **options):
    return c.post(
        "/api/change",
        json=dict(event=evt, confirmed=True, requestId=uuid.uuid4().hex, **options),
    )


def events(c):
    res = c.get("/api/calendar?anchor=2026-03-08&tz=UTC")
    assert res.is_success, res.text
    return res.json()["events"]


def test_calendar(client):
    event = dict(
        title="Workout",
        start="2026-03-07T10:00",
        end="2026-03-07T11:00",
        tz="America/New_York",
        repeat="DAILY",
        until="2026-03-10",
        reminders=[10, 10, 60],
    )
    res = mutate(client, event)
    assert res.is_success, res.text
    orig = res.json()
    rows = events(client)
    assert [e["display"][11:] for e in rows] == ["15:00", "14:00", "14:00", "14:00"]
    assert rows[0]["reminders"] == [10, 60]
    assert mutate(client, event, assistant=True, force=True).status_code == 409
    assert mutate(client, dict(event, start="2026-03-08T02:30")).status_code == 422
    moved = dict(event, start="2026-03-08T17:00", end="2026-03-08T18:00")
    res = mutate(client, moved, scope="one", occurrence="2026-03-08", **orig)
    assert res.is_success, res.text
    rows = events(client)
    assert len(rows) == 4 and rows[1]["display"].endswith("21:00")
    assert mutate(client, None, **orig).status_code == 409
    assert mutate(client, None, **res.json()).is_success
    assert mutate(
        client,
        None,
        scope="future",
        occurrence="2026-03-09",
        id=orig["id"],
        version=rows[0]["version"],
    ).is_success
    assert len(events(client)) == 1
    assert client.post("/api/google/start").status_code == 400
    assert client.get("/api/google/callback?state=bad&code=bad").status_code == 400
    assert client.post("/api/logout").is_success


def test_sync(client):
    item = dict(
        id="abc",
        etag='"1"',
        summary="Birthday",
        start={"date": "2026-01-01"},
        end={"date": "2026-01-02"},
        recurrence=["RRULE:FREQ=YEARLY"],
    )
    assert write_event(read_event(item, "Asia/Kolkata"))["start"] == item["start"]
    requests = []

    def mock(req):
        requests.append(req)
        if req.method == "GET":
            return httpx.Response(
                200, json={"nextSyncToken": "cursor", "items": [item]}
            )
        return httpx.Response(
            200,
            json={
                "id": "life" + req.url.path.split("/")[-1] + str(len(requests)),
                "etag": '"1"',
            },
        )

    with Session() as db, httpx.Client(transport=httpx.MockTransport(mock)) as c:
        for r in db.scalars(select(Record)):
            db.delete(r)
        db.commit()
        config = {"calendar": "demo"}
        exchange(db, config, c)
        exchange(db, get(db, "google"), c)
        assert "syncToken=cursor" in str(requests[-1].url)
        rows = list(db.scalars(select(Record)))
        assert len(rows) == 1
        row = rows[0]
        row.dirty = True
        db.commit()
        item.update(etag='"2"', summary="Changed")
        exchange(db, get(db, "google"), c)
        assert row.conflict and row.data["title"] == "Birthday"
        row.conflict = None
        row.dirty = False
        db.commit()
        item.update(etag='"3"', status="cancelled")
        exchange(db, get(db, "google"), c)
        assert row.deleted
        put(db, "google", {})
        db.commit()


def test_delivery(client):
    t = now().replace(tzinfo=None) + timedelta(minutes=9)
    res = mutate(
        client,
        dict(
            title="Coffee",
            start=t.isoformat(),
            end=(t + timedelta(hours=1)).isoformat(),
            tz="UTC",
            reminders=[10],
        ),
    )
    assert res.is_success
    assert client.post(
        "/api/device", json={"target": {"expo": "ExpoPushToken[test]"}}
    ).is_success
    with patch("backend.main.httpx.post") as send:
        send.return_value.raise_for_status.return_value.json.return_value = {
            "data": {"status": "ok"}
        }
        notify()
        notify()
        assert send.call_count == 1


def test_approval_and_idempotency(client):
    payload = dict(
        title="Submit form",
        kind="Deadline",
        start="2029-02-10T11:00",
        end="2029-02-10T11:15",
        tz="Asia/Kolkata",
    )
    cmd = dict(requestId=uuid.uuid4().hex, event=payload)
    assert client.post("/api/change", json=cmd).status_code == 400
    cmd["confirmed"] = True
    a = client.post("/api/change", json=cmd)
    b = client.post("/api/change", json=cmd)
    assert a.is_success and a.json() == b.json()
    result = client.get("/api/calendar?anchor=2029-02-10&tz=UTC").json()["events"]
    assert len(result) == 1 and result[0]["display"] == "2029-02-10T05:30"


def test_export_and_expired_cursor(client):
    import json

    with Session() as db:
        for row in db.scalars(select(Record)):
            db.delete(row)
        db.commit()
    event = dict(
        title="Read",
        start="2030-04-10T08:00",
        end="2030-04-10T09:00",
        tz="Asia/Kolkata",
    )
    a = mutate(client, event).json()
    remote = "life" + a["id"]
    calls = []

    def respond(req):
        calls.append(req.method)
        if req.method == "GET":
            if req.url.params.get("syncToken") == "expired":
                return httpx.Response(410)
            return httpx.Response(200, json={"items": [], "nextSyncToken": "new"})
        if req.method == "POST":
            assert json.loads(req.content)["id"] == remote
            return httpx.Response(200, json={"id": remote, "etag": "first"})
        if req.method == "PATCH":
            assert req.headers["if-match"] == "first"
            return httpx.Response(200, json={"id": remote, "etag": "second"})
        assert req.headers["if-match"] == "second"
        return httpx.Response(204)

    with httpx.Client(transport=httpx.MockTransport(respond)) as transport:
        with Session() as db:
            exchange(db, {"calendar": "mine", "cursor": "expired"}, transport)
            version = db.get(Record, a["id"]).version
        assert mutate(
            client, dict(event, title="Read DSA"), id=a["id"], version=version
        ).is_success
        with Session() as db:
            exchange(db, get(db, "google"), transport)
            version = db.get(Record, a["id"]).version
        assert mutate(client, None, id=a["id"], version=version).is_success
        with Session() as db:
            exchange(db, get(db, "google"), transport)
            put(db, "google", {})
            db.commit()
    assert calls == ["GET", "GET", "POST", "GET", "PATCH", "GET", "DELETE"]


def test_postgres_schema():
    from sqlalchemy import create_mock_engine

    from backend.core import Base

    sql = []
    engine = create_mock_engine(
        "postgresql+psycopg://",
        lambda cmd, *args, **kw: sql.append(str(cmd.compile(dialect=engine.dialect))),
    )
    Base.metadata.create_all(engine)
    assert any("life_entries" in s for s in sql) and any(
        "calendar_events" in s for s in sql
    )


def test_workspace(client):
    import base64

    def entry(value, **kw):
        return client.post(
            "/api/entry", json=dict(requestId=uuid.uuid4().hex, value=value, **kw)
        )

    note = dict(kind="note", title="Ideas", text="Private")
    saved = entry(
        note, filename="test.txt", content=base64.b64encode(b"test").decode()
    ).json()
    assert client.get("/api/attachment/" + saved["id"]).content == b"test"
    fresh = entry(dict(note, text="Edited"), **saved).json()
    assert entry(note, **saved).status_code == 409
    assert entry(None, **fresh).is_success
    assert client.get("/api/attachment/" + saved["id"]).status_code == 404
    assert (
        entry(
            {"kind": "job", "title": "Sample", "url": "javascript:void(0)"}
        ).status_code
        == 422
    )
    task = dict(kind="task", title="Review work", minutes=30)
    a = entry(task).json()
    b = entry(dict(task, title="Study")).json()
    cmd = dict(
        blocks=[
            dict(**a, start="2032-02-11T10:00"),
            dict(**b, start="2032-02-11T10:15"),
        ],
        tz="Asia/Kolkata",
        requestId=uuid.uuid4().hex,
        confirmed=True,
    )
    assert client.post("/api/plan", json=cmd).status_code == 409

    def snapshot():
        return client.get("/api/calendar?anchor=2032-02-11&tz=Asia%2FKolkata").json()

    assert all(i["kind"] == "task" for i in snapshot()["items"])
    assert len(snapshot()["items"]) == 2
    cmd["blocks"][1]["start"] = "2032-02-11T10:30"
    res = client.post("/api/plan", json=cmd)
    assert res.is_success, res.text
    assert client.post("/api/plan", json=cmd).json() == res.json()
    assert not snapshot()["items"]
    assert len([e for e in snapshot()["events"] if e["kind"] == "Task"]) == 2
    block = snapshot()["events"][0]
    changed = mutate(
        client,
        dict(block, status="Completed"),
        id=block["id"],
        version=block["version"],
        taskInfo=dict(block["taskInfo"], priority="High"),
    )
    assert changed.is_success, changed.text
    assert snapshot()["events"][0]["taskInfo"]["priority"] == "High"
    habit = entry(
        dict(kind="habit", title="Walk", reminder="09:00", tz="Asia/Kolkata")
    ).json()
    assert len(snapshot()["alerts"]) >= 60
    assert entry(None, **habit).is_success
    assert not snapshot()["alerts"]


def test_job_import(client):
    from backend.life import cache

    with patch("backend.life.httpx.get") as request:
        request.return_value.raise_for_status.return_value.json.return_value = {
            "jobs": [
                {
                    "title": "Engineer",
                    "company_name": "Demo",
                    "url": "https://remotive.com/test",
                }
            ]
        }
        assert client.get("/api/openings").json()[0]["topic"] == "Demo"
        assert client.get("/api/openings").is_success
        assert request.call_count == 1
        cache.update(until=0, jobs=[])


def test_voice_transaction(client):
    batch = dict(
        requestId=uuid.uuid4().hex,
        tz="Asia/Kolkata",
        confirmed=False,
        actions=[
            dict(op="create", item=dict(kind="habit", title="Voice check-in test")),
            dict(
                op="schedule",
                event=dict(
                    title="Voice appointment",
                    start="2038-01-04T09:00",
                    end="2038-01-04T10:00",
                    tz="Asia/Kolkata",
                ),
            ),
        ],
    )

    def submit():
        return client.post("/api/voice/apply", json=batch)

    assert submit().status_code == 400
    batch["confirmed"] = True
    result = submit().raise_for_status().json()
    assert submit().json() == result
    batch["requestId"] = uuid.uuid4().hex
    assert submit().status_code == 409
    data = client.get("/api/calendar?anchor=2038-01-04&tz=Asia/Kolkata").json()
    rows = [i for i in data["items"] if i["title"] == "Voice check-in test"]
    assert len(rows) == 1
    assert len([e for e in data["events"] if e["title"] == "Voice appointment"]) == 1
    batch["actions"] = [dict(op="log", id=rows[0]["id"], version=rows[0]["version"])]
    assert submit().is_success
    batch["requestId"] = uuid.uuid4().hex
    assert submit().status_code == 409


def test_voice_needs_consent(client, monkeypatch):
    monkeypatch.setattr("backend.voice.dotenv_values", lambda *a, **kw: {})
    monkeypatch.setenv("GROQ_API_KEY", "test-key")
    monkeypatch.setenv("LIFE_CLOUD_ENABLED", "0")
    with patch("backend.voice.httpx.post") as post:
        prompt = dict(text="Gym tomorrow", consent=True)
        assert client.post("/api/voice/think", json=prompt).status_code == 503
        monkeypatch.setenv("LIFE_CLOUD_ENABLED", "1")
        assert (
            client.post(
                "/api/voice/think", json=dict(prompt, consent=False)
            ).status_code
            == 403
        )
        assert client.post("/api/voice/transcribe", content=b"ab").status_code == 403
        post.assert_not_called()
        post.return_value = httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": '{"answer":"When?","actions":[]}'}}]
            },
        )
        assert client.post("/api/voice/think", json=prompt).json() == dict(
            answer="When?", actions=[]
        )
        monkeypatch.setenv("GROQ_CHAT_MODEL", "llama-3.3-70b-versatile")
        assert client.post("/api/voice/think", json=prompt).status_code == 200
        assert post.call_args.kwargs["json"]["model"] == "openai/gpt-oss-20b"
    with patch("backend.voice.httpx.AsyncClient.post") as upload:
        upload.return_value = httpx.Response(200, json={"text": "Yes"})
        headers = {"content-type": "audio/mp4", "x-voice-consent": "yes"}
        reply = client.post(
            "/api/voice/transcribe", headers=headers, content=b"test-clip"
        )
        assert reply.json() == {"text": "Yes"}
        assert upload.call_args.kwargs["data"]["model"] == "whisper-large-v3"
        assert "prompt" not in upload.call_args.kwargs["data"]
        assert "language" not in upload.call_args.kwargs["data"]
        for language in ("en", "hi"):
            reply = client.post(
                "/api/voice/transcribe?language=" + language,
                headers=headers,
                content=b"test-clip",
            )
            assert reply.json() == {"text": "Yes"}
            assert upload.call_args.kwargs["data"]["language"] == language
        assert upload.call_args.kwargs["data"]["response_format"] == "verbose_json"
        for bad in (
            {
                "text": "Hinglish channel. "
                + "I'm here to talk about the Hinglish system. " * 2
            },
            {
                "text": "Thank you.",
                "segments": [{"no_speech_prob": 0.70, "avg_logprob": -0.71}],
            },
        ):
            upload.return_value = httpx.Response(200, json=bad)
            assert (
                client.post(
                    "/api/voice/transcribe", headers=headers, content=b"test-clip"
                ).status_code
                == 422
            )
        assert upload.call_args.kwargs["files"]["file"] == (
            "answer.mp4",
            b"test-clip",
            "audio/mp4",
        )
