"""Print fresh optional configuration values in a private terminal."""

from base64 import urlsafe_b64encode

from cryptography.fernet import Fernet
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat


def encode(raw):
    return urlsafe_b64encode(raw).decode().rstrip("=")


if __name__ == "__main__":
    private = ec.generate_private_key(ec.SECP256R1())
    public = private.public_key().public_bytes(
        Encoding.X962, PublicFormat.UncompressedPoint
    )
    print("GOOGLE_TOKEN_KEY=" + Fernet.generate_key().decode())
    print("VAPID_PUBLIC_KEY=" + encode(public))
    print(
        "VAPID_PRIVATE_KEY="
        + encode(private.private_numbers().private_value.to_bytes(32, "big"))
    )
