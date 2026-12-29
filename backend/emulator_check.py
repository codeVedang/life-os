"""Integration check. Requires a local emulator. Never runs on a production database."""

import os
import uuid
from google.auth.credentials import AnonymousCredentials
from google.cloud.firestore import Client
from fastapi import HTTPException
from unittest.mock import patch
from tempfile import TemporaryDirectory


def main():
    host = os.environ.get("FIRESTORE_EMULATOR_HOST", "")
    if (
        host.split(":")[0] not in ("localhost", "127.0.0.1")
        or not host.split(":")[-1].isdigit()
    ):
        raise RuntimeError("Start the local Firestore emulator first.")
    with TemporaryDirectory(ignore_cleanup_errors=True) as directory:
        os.environ.update(
            LIFE_FIREBASE="1",
            DATA_DIR=directory,
            FIREBASE_OWNER_UID=uuid.uuid4().hex,
            GOOGLE_CLIENT_ID="",
            GOOGLE_CLIENT_SECRET="",
        )
        run()


def run():
    from .firebase_store import Store
    from .main import app
    from fastapi.testclient import TestClient

    client = Client(project="demo-lifeos", credentials=AnonymousCredentials())
    uid = uuid.uuid4().hex
    writer = Store(client, uid)
    assert not list(writer.read())
    row = {"id": "demo", "file": b"test" * 300000, "data": {"title": "Study"}}
    writer.write({("life_entries", "demo"): row})
    stale = Store(client, uid)
    assert list(stale.read()) == [("life_entries", row)]
    writer.write({("life_entries", "demo"): None})
    try:
        stale.write({("life_entries", "demo"): row})
    except HTTPException:
        assert stale.failed
    else:
        raise AssertionError("A stale writer must not replace changes")
    assert not list(Store(client, uid).read())
    print("Emulator verified write, restore, delete and stale-write rejection.")
    owner = os.environ["FIREBASE_OWNER_UID"]
    member = uuid.uuid4().hex
    email = "second@example.com"
    Store(client, owner, member).meta.create(dict(schema=1, enabled=True, email=email))
    identity = dict(
        uid=owner, email_verified=True, firebase={"sign_in_provider": "google.com"}
    )
    with (
        patch("backend.firebase_store.firebase_app"),
        patch("firebase_admin.firestore.client", return_value=client),
        patch("firebase_admin.auth.verify_id_token", return_value=identity) as verify,
        TestClient(app) as web,
    ):
        url = "/api/calendar?anchor=2030-04-03&tz=UTC"
        assert web.get(url).status_code == 401
        assert web.post("/api/login", json={"key": "any"}).status_code == 403
        headers = {
            "Authorization": "Bearer simulated",
            "Origin": "https://lifeos-d0e7a.web.app",
        }
        response = web.post(
            "/api/voice/apply",
            headers=headers,
            json=dict(
                confirmed=True,
                requestId=uuid.uuid4().hex,
                tz="UTC",
                actions=[
                    dict(op="create", item=dict(kind="note", title="Demo note")),
                    dict(
                        op="schedule",
                        event=dict(
                            title="Demo event",
                            tz="UTC",
                            start="2030-04-03T10:00",
                            end="2030-04-03T10:30",
                        ),
                    ),
                ],
            ),
        )
        response.raise_for_status()
        assert response.headers["access-control-allow-origin"] == headers["Origin"]
        snapshot = web.get(url, headers=headers).raise_for_status().json()
        assert (
            snapshot["items"][0]["title"] == "Demo note"
            and snapshot["events"][0]["title"] == "Demo event"
        )
        assert {name for name, row in Store(client, owner).read()} >= {
            "life_entries",
            "calendar_events",
            "calendar_settings",
        }
        guest = dict(identity, uid="second", email=email)
        verify.return_value = dict(guest, email_verified=False)
        assert web.get(url, headers=headers).status_code == 403
        verify.return_value = dict(guest, email="stranger@example.com")
        assert web.get(url, headers=headers).status_code == 403
        verify.return_value = guest
        empty = web.get(url, headers=headers).raise_for_status().json()
        assert not empty["items"] and not empty["events"]
        assert not empty["google"]["connected"]
        web.post(
            "/api/voice/apply",
            headers=headers,
            json=dict(
                confirmed=True,
                requestId=uuid.uuid4().hex,
                tz="UTC",
                actions=[dict(op="create", item=dict(kind="note", title="Private"))],
            ),
        ).raise_for_status()
        assert [
            r["data"]["title"]
            for n, r in Store(client, owner, member).read()
            if n == "life_entries"
        ] == ["Private"]
        verify.side_effect = lambda token, **kw: (
            guest if token == "second" else identity
        )
        from concurrent.futures import ThreadPoolExecutor

        def check_user(i):
            h = {"Authorization": "Bearer second"} if i % 2 else headers
            data = web.get(url, headers=h).raise_for_status().json()
            assert [r["title"] for r in data["items"]] == [
                "Private" if i % 2 else "Demo note"
            ]
            assert len(data["events"]) == (0 if i % 2 else 1)

        with ThreadPoolExecutor(4) as pool:
            list(pool.map(check_user, range(16)))
        from urllib.parse import parse_qs, urlparse
        from .core import workspace
        from . import firebase_store

        second = {"Authorization": "Bearer second"}
        web.post(
            "/api/device", headers=second, json={"target": {"fcm": "z" * 40}}
        ).raise_for_status()

        def has_device(source):
            return any(
                n == "calendar_settings" and r["key"].startswith("device:")
                for n, r in source.read()
            )

        assert has_device(Store(client, owner, member))
        assert not has_device(Store(client, owner))
        with (
            patch("backend.google.ready", True),
            patch(
                "backend.google.callback",
                side_effect=lambda *args: (
                    workspace.get() is firebase_store.members[email]
                ),
            ),
        ):
            for h, is_member in [(headers, False), (second, True)]:
                link = (
                    web.post("/api/google/start", headers=h)
                    .raise_for_status()
                    .json()["url"]
                )
                nonce = parse_qs(urlparse(link).query)["state"][0]
                result = web.get(
                    "/api/google/callback", params={"state": nonce, "code": "test"}
                )
                assert result.raise_for_status().json() is is_member
            assert web.get("/api/google/callback?state=unknown").status_code == 400
        print("Concurrent workspace isolation and verified Google membership passed.")
    print(
        "API owner gate, hosted CORS and multi-module persistence passed with simulated identity."
    )


if __name__ == "__main__":
    main()
