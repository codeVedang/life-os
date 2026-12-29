"""Single-writer Firestore persistence for the existing transactional workspace."""

import base64
import hashlib
import json
import os
import uuid
import threading
from collections import defaultdict
from fastapi import HTTPException
from sqlalchemy import event, select
from .core import Record, Setting, Log, Session, engine
from .life import Entry

PROJECT = "lifeos-d0e7a"
TABLES = {m.__tablename__: m.__table__ for m in (Entry, Record, Setting, Log)}
SIZE = 700000
store = None


def firebase_app():
    import firebase_admin

    try:
        return firebase_admin.get_app("life")
    except ValueError:
        credential = None
        encoded = os.getenv("FIREBASE_ADMIN_BASE64")
        if encoded:
            from firebase_admin import credentials

            try:
                account = json.loads(base64.b64decode(encoded, validate=True))
                if (
                    account["project_id"] != PROJECT
                    or account["type"] != "service_account"
                ):
                    raise ValueError()
                credential = credentials.Certificate(account)
            except (KeyError, TypeError, ValueError):
                raise RuntimeError(
                    "Invalid LIFE OS Firebase Admin credential."
                ) from None
        return firebase_admin.initialize_app(
            credential=credential, options={"projectId": PROJECT}, name="life"
        )


def verify_local_owner(token):
    from google.oauth2.id_token import verify_firebase_token
    from google.auth.transport.requests import Request
    from google.auth.exceptions import GoogleAuthError, TransportError
    from .core import root

    owner = os.getenv("FIREBASE_OWNER_UID", "").strip()
    email = os.getenv("FIREBASE_OWNER_EMAIL", "").strip()
    path = root / "owner-email.txt"
    if not email and path.is_file():
        email = path.read_text(encoding="utf-8-sig").strip()
    if not owner and not email:
        raise HTTPException(
            503,
            "Run Configure Google Login.cmd on your PC to choose your Google account.",
        )
    try:
        claims = verify_firebase_token(token, Request(), audience=PROJECT)
    except TransportError:
        raise HTTPException(503, "Unable to reach Google. Please try again.")
    except (GoogleAuthError, ValueError, TypeError, KeyError):
        raise HTTPException(401, "Google could not verify this sign-in.")
    if (
        claims.get("iss") != "https://securetoken.google.com/" + PROJECT
        or not claims.get("sub")
        or claims.get("email_verified") is not True
        or claims.get("firebase", {}).get("sign_in_provider") != "google.com"
        or (owner and claims["sub"] != owner)
        or (email and claims.get("email", "").casefold() != email.casefold())
    ):
        raise HTTPException(403, "This Google account has no access to LIFE OS.")


def verify_owner(token):
    from firebase_admin import auth

    try:
        user = auth.verify_id_token(token, app=firebase_app())
    except (ValueError, auth.InvalidIdTokenError):
        raise HTTPException(401, "Sign in again.")
    except Exception:
        raise HTTPException(503, "Could not verify sign-in.")
    if (
        not os.getenv("FIREBASE_OWNER_UID")
        or user.get("uid") != os.getenv("FIREBASE_OWNER_UID")
        or user.get("email_verified") is not True
        or user.get("firebase", {}).get("sign_in_provider") != "google.com"
    ):
        raise HTTPException(403, "Owner access only.")


def send_push(token, msg, tag):
    from firebase_admin import messaging

    messaging.send(
        messaging.Message(
            token=token,
            data=dict(msg, tag=tag),
            webpush=messaging.WebpushConfig(headers={"TTL": "300"}),
        ),
        app=firebase_app(),
    )


def identifier(name, key):
    return name + "-" + hashlib.sha256(str(key).encode()).hexdigest()


def encode(row):
    value = dict(row)
    if value.get("file") is not None:
        value["file"] = base64.b64encode(value["file"]).decode()
    raw = json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()
    return [raw[i : i + SIZE] for i in range(0, len(raw), SIZE)]


def decode(parts):
    row = json.loads(b"".join(parts))
    if row.get("file") is not None:
        row["file"] = base64.b64decode(row["file"], validate=True)
    return row


class Store:
    def __init__(self, client, uid):
        if not uid or "/" in uid:
            raise RuntimeError("Set FIREBASE_OWNER_UID before starting.")
        self.client = client
        self.meta = client.collection("lifeOwners").document(uid)
        self.rows = self.meta.collection("rows")
        self.counts = {}
        self.guard = threading.Lock()
        self.failed = False
        self.version = None

    def read(self):
        head = self.meta.get()
        if head.exists and head.get("schema") != 1:
            raise RuntimeError("Unknown LIFE schema")
        grouped = defaultdict(dict)
        for doc in self.rows.stream():
            record = doc.to_dict()
            group, index = doc.id.rsplit("-", 1)
            grouped[group][int(index)] = record["chunk"]
            self.counts[group] = record["count"]
        if self.meta.get().update_time != head.update_time:
            raise RuntimeError(
                "Firestore changed during startup. Retry with one server."
            )
        if grouped and not head.exists:
            raise RuntimeError("Missing workspace metadata")
        self.version = head.update_time
        for group, chunks in grouped.items():
            name = group.rsplit("-", 1)[0]
            if len(chunks) != self.counts[group]:
                raise RuntimeError("Incomplete record")
            row = decode([chunks[i] for i in range(len(chunks))])
            pk = list(TABLES[name].primary_key)[0].name
            if identifier(name, row[pk]) != group:
                raise RuntimeError("Mismatched Firestore row")
            yield name, row

    def write(self, changes):
        with self.guard:
            if self.failed:
                raise HTTPException(503, "Restart the server to reload Firestore.")
            batch = self.client.batch()
            if self.version:
                batch.update(
                    self.meta,
                    {"revision": uuid.uuid4().hex},
                    option=self.client.write_option(last_update_time=self.version),
                )
            else:
                batch.create(self.meta, {"schema": 1})
            counts = {}
            size = 0
            ops = 1
            for (name, key), row in changes.items():
                group = identifier(name, key)
                parts = [] if row is None else encode(row)
                counts[group] = len(parts)
                for index, chunk in enumerate(parts):
                    size += len(chunk)
                    batch.set(
                        self.rows.document(f"{group}-{index}"),
                        {"count": len(parts), "chunk": chunk},
                    )
                    ops += 1
                for index in range(len(parts), self.counts.get(group, 0)):
                    batch.delete(self.rows.document(f"{group}-{index}"))
                    ops += 1
            if size > 9200000 or ops > 480:
                raise HTTPException(
                    413, "Too many changes in one save. Use smaller batches."
                )
            try:
                self.version = batch.commit(timeout=30)[0].update_time
                self.counts.update(counts)
            except Exception as exc:
                self.failed = True
                raise HTTPException(
                    503,
                    "Could not confirm Firestore save. Restart the server to reconcile.",
                ) from exc


def collect(db, ctx):
    changes = db.info.setdefault("fire_changes", set())
    for obj in list(db.new) + list(db.dirty) + list(db.deleted):
        table = obj.__table__
        changes.add((table.name, getattr(obj, list(table.primary_key)[0].name)))


def publish(db):
    db.flush()
    rows = {}
    for name, key in db.info.pop("fire_changes", set()):
        table = TABLES[name]
        rows[name, key] = (
            db.execute(select(table).where(list(table.primary_key)[0] == key))
            .mappings()
            .first()
        )
    if rows:
        store.write(rows)
        db.info["published"] = True


def rollback(db):
    db.info.pop("fire_changes", None)
    if db.info.pop("published", False):
        store.failed = True


def committed(db):
    db.info.pop("published", None)


def start():
    from firebase_admin import firestore

    global store
    if os.getenv("FIREBASE_AUTH_EMULATOR_HOST"):
        raise RuntimeError("Hosted sign-in requires production token verification.")
    store = Store(
        firestore.client(app=firebase_app()), os.environ.get("FIREBASE_OWNER_UID")
    )
    with engine.begin() as c:
        for name, row in store.read():
            c.execute(TABLES[name].insert().values(**row))
    for action, fn in [
        ("after_flush", collect),
        ("before_commit", publish),
        ("after_rollback", rollback),
        ("after_commit", committed),
    ]:
        event.listen(Session, action, fn)
