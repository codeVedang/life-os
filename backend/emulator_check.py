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
    identity = dict(
        uid=owner, email_verified=True, firebase={"sign_in_provider": "google.com"}
    )
    with (
        patch("backend.firebase_store.firebase_app"),
        patch("firebase_admin.firestore.client", return_value=client),
        patch("firebase_admin.auth.verify_id_token", return_value=identity),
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
    print(
        "API owner gate, hosted CORS and multi-module persistence passed with simulated identity."
    )


if __name__ == "__main__":
    main()
