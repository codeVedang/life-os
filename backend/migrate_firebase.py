"""One-way, empty-destination import. No write unless explicitly requested."""

import argparse
import os
from pathlib import Path
import sqlite3
from sqlalchemy import create_engine, select
from .firebase_store import TABLES, Store, PROJECT, firebase_app, encode


def read_source(source):
    uri = source.resolve(strict=True).as_uri() + "?mode=ro"
    sql = create_engine("sqlite://", creator=lambda: sqlite3.connect(uri, uri=True))
    rows = {}
    with sql.connect() as db:
        db.exec_driver_sql("BEGIN")
        for name, table in TABLES.items():
            if name == "calendar_settings":
                continue
            for value in db.execute(select(table)).mappings():
                record = dict(value)
                if name == "calendar_events":
                    if record["conflict"]:
                        raise RuntimeError(
                            "Resolve calendar conflicts before migrating."
                        )
                    record.update(remote=None, etag=None, dirty=True)
                rows[name, record[list(table.primary_key)[0].name]] = record
    sql.dispose()
    return rows


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--source", type=Path, default=Path("data/life.db"))
    p.add_argument("--apply", action="store_true")
    args = p.parse_args()
    rows = read_source(args.source)
    sizes = [len(chunk) for row in rows.values() for chunk in encode(row)]
    print(
        f"{len(rows)} rows, {len(sizes)} document chunks, {sum(sizes)} bytes. Destination {PROJECT}."
    )
    if not args.apply or not rows:
        print("No Firestore writes.")
        return
    from firebase_admin import firestore

    dest = Store(
        firestore.client(app=firebase_app()), os.environ.get("FIREBASE_OWNER_UID")
    )
    if list(dest.read()) or dest.version is not None:
        raise RuntimeError("Destination already initialized. Import cancelled.")
    dest.write(rows)
    restored = {
        (name, row[list(TABLES[name].primary_key)[0].name]): row
        for name, row in dest.read()
    }
    if rows != restored:
        raise RuntimeError("Verification failed. Do not switch to this workspace.")
    print("Import verified. Local data unchanged.")


if __name__ == "__main__":
    main()
