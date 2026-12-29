import pytest
from unittest.mock import patch, MagicMock
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from fastapi import HTTPException


def test_cloud_store(monkeypatch):
    from . import firebase_store as f
    from .core import Base, Setting
    from .life import Entry
    from .migrate_firebase import read_source
    from tempfile import TemporaryDirectory
    from pathlib import Path

    with TemporaryDirectory() as folder:
        path = Path(folder) / "test.db"
        engine = create_engine(f"sqlite:///{path}")
        Base.metadata.create_all(engine)
        sessions = sessionmaker(engine)
        cloud = MagicMock()
        store = f.Store(cloud, "owner")
        monkeypatch.setattr(f, "store", store)
        for action, fn in [
            ("after_flush", f.collect),
            ("before_commit", f.publish),
            ("after_rollback", f.rollback),
            ("after_commit", f.committed),
        ]:
            event.listen(sessions, action, fn)
        batch = cloud.batch.return_value
        with sessions.begin() as db:
            item = Entry(
                data={"kind": "note", "title": "कल"},
                created="now",
                updated="now",
                filename="photo",
                file=b"x" * 900000,
            )
            db.add(item)
            db.flush()
            key = item.id
            db.add(Setting(key="device:test", value={"test": True}))
        assert batch.commit.call_count == 1 and batch.set.call_count == 3
        parts = [
            c.args[1]["chunk"]
            for c in batch.set.call_args_list
            if c.args[1]["count"] == 2
        ]
        rows = read_source(path)
        assert len(rows) == 1 and rows["life_entries", key] == f.decode(parts)
        with sessions.begin() as db:
            db.get(Entry, key).file = None
        assert batch.delete.call_count == 1
        with sessions.begin() as db:
            db.delete(db.get(Entry, key))
        assert batch.delete.call_count == 2
        batch.commit.side_effect = RuntimeError("offline")
        with pytest.raises(HTTPException), sessions.begin() as db:
            db.add(Setting(key="fail", value={}))
        with sessions() as db:
            assert db.get(Setting, "fail") is None and store.failed
        engine.dispose()


def test_auth_owner(monkeypatch):
    from . import firebase_store as f

    monkeypatch.setenv("FIREBASE_OWNER_UID", "approved")
    with (
        patch.object(f, "firebase_app"),
        patch("firebase_admin.auth.verify_id_token") as verify,
    ):
        owner = dict(
            uid="approved",
            email_verified=True,
            firebase={"sign_in_provider": "google.com"},
        )
        verify.return_value = owner
        f.verify_owner("test")
        for invalid in [
            dict(owner, uid="someone"),
            dict(owner, email_verified=False),
            dict(owner, firebase={}),
        ]:
            verify.return_value = invalid
            with pytest.raises(HTTPException) as error:
                f.verify_owner("test")
            assert error.value.status_code == 403
        verify.side_effect = ValueError()
        with pytest.raises(HTTPException) as error:
            f.verify_owner("test")
        assert error.value.status_code == 401
