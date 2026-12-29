"""Install the optional, checksum-pinned Qwen weights locally."""

import hashlib
from pathlib import Path

import httpx

URL = "https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf"
SHA256 = "74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db"
DEST = Path("data/qwen2.5-0.5b-instruct-q4_k_m.gguf")


def install():
    DEST.parent.mkdir(exist_ok=True)
    if DEST.exists():
        raise SystemExit("Model file already exists")
    partial = DEST.with_suffix(".partial")
    with httpx.stream("GET", URL, follow_redirects=True, timeout=100) as response:
        if response.status_code != 200:
            raise RuntimeError(f"Model download failed ({response.status_code})")
        with partial.open("wb") as f:
            for chunk in response.iter_bytes(chunk_size=1024 * 1024):
                f.write(chunk)
    with partial.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != SHA256:
            raise ValueError("Incomplete or incorrect download")
    partial.rename(DEST)
    print("Local model verified and installed.")


if __name__ == "__main__":
    install()
