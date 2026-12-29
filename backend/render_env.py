"""Prepare one Render environment import, without exporting desktop credentials."""

import base64
import json
from pathlib import Path

from dotenv import dotenv_values
from firebase_admin import credentials


def build(admin_path=None):
    source = dotenv_values(".env", interpolate=False)
    downloads = Path.home() / "Downloads"
    matches = []
    for path in (
        [Path(admin_path)]
        if admin_path
        else downloads.glob("lifeos-d0e7a-firebase-adminsdk-*.json")
    ):
        try:
            if path.stat().st_size > 64000:
                continue
            account = json.loads(path.read_text(encoding="utf-8-sig"))
            if (
                isinstance(account, dict)
                and account.get("project_id") == "lifeos-d0e7a"
                and account.get("type") == "service_account"
            ):
                credentials.Certificate(account)
                matches.append((path.stat().st_mtime, account))
        except (OSError, ValueError, KeyError, TypeError):
            continue
    if not matches:
        raise SystemExit(
            "Download the LIFE OS Firebase Admin JSON to Downloads and run again."
        )
    account = max(matches, key=lambda m: m[0])[1]
    env = dict(
        LIFE_FIREBASE="1",
        LIFE_LOCAL_FIRESTORE="0",
        ENABLE_LOCAL_AI="0",
        GROQ_CHAT_MODEL=source.get("GROQ_CHAT_MODEL") or "llama-3.3-70b-versatile",
        FIREBASE_ADMIN_BASE64=base64.b64encode(json.dumps(account).encode()).decode(),
    )
    for name in (
        "FIREBASE_OWNER_UID",
        "FIREBASE_VAPID_PUBLIC_KEY",
        "GOOGLE_CLIENT_ID",
        "GOOGLE_CLIENT_SECRET",
        "GOOGLE_TOKEN_KEY",
        "LIFE_CLOUD_ENABLED",
        "GROQ_API_KEY",
    ):
        value = source.get(name)
        if not value or any(c in value for c in "\r\n #"):
            raise SystemExit("Missing or invalid setting: " + name)
        env[name] = value
    dest = Path("data/render/render.env")
    dest.parent.mkdir(exist_ok=True, parents=True)
    temp = dest.with_suffix(".tmp")
    temp.write_text("".join(f"{k}={v}\n" for k, v in env.items()), encoding="utf8")
    if dotenv_values(temp, interpolate=False) != env:
        raise SystemExit("Environment validation failed.")
    temp.replace(dest)
    print("Ready to import:", dest.resolve())


if __name__ == "__main__":
    build()
