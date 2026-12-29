import re
from getpass import getpass
from dotenv import set_key


def main():
    print(
        "Use a NEW Groq key with billing disabled. This saves it in your private .env file."
    )
    key = getpass(
        "Paste the new key (hidden) and press Enter, or press Enter to cancel: "
    ).strip()
    if not re.fullmatch(r"gsk_[a-zA-Z0-9_-]{24,180}", key):
        print("No changes made. Check the key format.")
        return
    set_key(".env", "GROQ_API_KEY", key)
    set_key(".env", "LIFE_CLOUD_ENABLED", "1")
    print(
        "Saved. Refresh LIFE OS and enable Groq in Menu > Settings. No test request was sent."
    )


if __name__ == "__main__":
    main()
