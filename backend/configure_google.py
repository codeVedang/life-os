from pathlib import Path
import os
import re
from dotenv import load_dotenv


def main():
    load_dotenv()
    if os.getenv("FIREBASE_OWNER_EMAIL") or os.getenv("FIREBASE_OWNER_UID"):
        print(
            "An owner is already set in the server environment. Update that setting instead."
        )
        return
    path = Path(os.getenv("DATA_DIR", "data")) / "owner-email.txt"
    address = input("Enter your Google email address only: ").strip()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", address):
        print("No change made. Check the email address.")
        return
    path.parent.mkdir(exist_ok=True)
    path.write_text(address, encoding="utf-8")
    print(
        "Saved. Use Continue with Google on http://localhost:8000. Restart the server to end existing sessions."
    )


if __name__ == "__main__":
    main()
