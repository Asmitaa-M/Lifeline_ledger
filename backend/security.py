"""Cryptography, password hashing, JWT and role guards.

PRIVATE KEYS live only in backend/keys/keyring.json (git-ignored, chmod 600) and are never
returned by any API. In production use an HSM / cloud KMS instead of a file.
"""
import base64, hashlib, hmac, json, os, secrets, time
from datetime import datetime, timedelta, timezone
from pathlib import Path
import jwt
from fastapi import Depends, HTTPException, Header
from nacl.signing import SigningKey, VerifyKey
from nacl.exceptions import BadSignatureError
from sqlalchemy.orm import Session
from database import get_db, BASE_DIR
import models

KEYS_DIR = Path(os.getenv("LL_KEYS_DIR", BASE_DIR / "keys"))
KEYRING_FILE = KEYS_DIR / "keyring.json"
JWT_ALG = "HS256"
JWT_HOURS = 24            # long enough for a volunteer shift that is partly offline
HASH_GENESIS = "0" * 64


# ---------- canonical JSON + hashing ----------
def canonical(obj) -> bytes:
    """Deterministic bytes: sorted keys, no spaces, ASCII only. The browser uses the same rules."""
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode("ascii")


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


# ---------- Ed25519 ----------
def new_keypair():
    sk = SigningKey.generate()
    return sk.encode().hex(), sk.verify_key.encode().hex()


def sign_bytes(seed_hex: str, msg: bytes) -> str:
    return SigningKey(bytes.fromhex(seed_hex)).sign(msg).signature.hex()


def verify_sig(pub_hex: str, msg: bytes, sig_hex: str) -> bool:
    try:
        VerifyKey(bytes.fromhex(pub_hex)).verify(msg, bytes.fromhex(sig_hex))
        return True
    except (BadSignatureError, ValueError, TypeError):
        return False


def fingerprint(pub_hex: str) -> str:
    h = sha256_hex(bytes.fromhex(pub_hex))[:16].upper()
    return "-".join(h[i:i + 4] for i in range(0, 16, 4))


# ---------- keyring (private material) ----------
def _load_keyring() -> dict:
    KEYS_DIR.mkdir(parents=True, exist_ok=True)
    if KEYRING_FILE.exists():
        return json.loads(KEYRING_FILE.read_text())
    ring = {"root": None, "delegates": {}, "jwt_secret": secrets.token_hex(32), "pepper": secrets.token_hex(16)}
    seed, pub = new_keypair()
    ring["root"] = {"seed": seed, "public": pub}
    _save_keyring(ring)
    return ring


def _save_keyring(ring: dict):
    KEYS_DIR.mkdir(parents=True, exist_ok=True)
    KEYRING_FILE.write_text(json.dumps(ring))
    try:
        os.chmod(KEYRING_FILE, 0o600)
    except OSError:
        pass


_ring_cache = None


def keyring() -> dict:
    global _ring_cache
    if _ring_cache is None:
        _ring_cache = _load_keyring()
    return _ring_cache


def reset_keyring_cache():
    global _ring_cache
    _ring_cache = None


def root_public() -> str:
    return keyring()["root"]["public"]


def create_delegate(db: Session, key_id: str, name: str, days_valid: int = 365) -> models.Authority:
    """Make a delegate keypair and have the ROOT key sign its certificate."""
    ring = keyring()
    seed, pub = new_keypair()
    ring["delegates"][key_id] = seed
    _save_keyring(ring)
    valid_until = datetime.now(timezone.utc) + timedelta(days=days_valid)
    cert = {"key_id": key_id, "public_key": pub, "type": "delegate", "name": name,
            "valid_until": valid_until.strftime("%Y-%m-%dT%H:%M:%SZ")}
    cert_bytes = canonical(cert)
    auth = models.Authority(key_id=key_id, name=name, public_key=pub, is_root=False,
                            cert_payload=cert_bytes.decode(), cert_signature=sign_bytes(ring["root"]["seed"], cert_bytes),
                            status="active", valid_until=valid_until)
    db.add(auth)
    return auth


def sign_with_delegate(key_id: str, msg: bytes) -> str:
    seed = keyring()["delegates"].get(key_id)
    if not seed:
        raise HTTPException(500, "Signing key unavailable")
    return sign_bytes(seed, msg)


def contact_hash(phone: str) -> str:
    """HMAC with a server pepper. Used ONLY to spot duplicate registrations. Hashing != anonymisation."""
    return hmac.new(keyring()["pepper"].encode(), phone.encode(), hashlib.sha256).hexdigest()


# ---------- passwords ----------
def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 200_000)
    return f"pbkdf2_sha256$200000${salt}${dk.hex()}"


def check_password(password: str, stored: str) -> bool:
    try:
        _, iters, salt, digest = stored.split("$")
        dk = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), int(iters))
        return hmac.compare_digest(dk.hex(), digest)
    except ValueError:
        return False


# ---------- JWT + roles ----------
def make_token(user: models.User) -> str:
    exp = datetime.now(timezone.utc) + timedelta(hours=JWT_HOURS)
    return jwt.encode({"sub": user.username, "role": user.role, "exp": exp}, keyring()["jwt_secret"], algorithm=JWT_ALG)


def current_user(authorization: str = Header(None), db: Session = Depends(get_db)) -> models.User:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Not authenticated")
    try:
        data = jwt.decode(authorization.split(" ", 1)[1], keyring()["jwt_secret"], algorithms=[JWT_ALG])
    except jwt.PyJWTError:
        raise HTTPException(401, "Invalid or expired token")
    user = db.query(models.User).filter_by(username=data["sub"], active=True).first()
    if not user:
        raise HTTPException(401, "Unknown user")
    return user


def require_roles(*roles):
    def dep(user: models.User = Depends(current_user)):
        if user.role not in roles:
            raise HTTPException(403, f"Role '{user.role}' is not allowed to do this")
        return user
    return dep


# ---------- tiny login throttle (in-memory; use Redis in production) ----------
_fails: dict = {}


def throttle_check(key: str):
    n, until = _fails.get(key, (0, 0))
    if until > time.time():
        raise HTTPException(429, "Too many failed logins. Try again in a minute.")


def throttle_fail(key: str):
    n, _ = _fails.get(key, (0, 0))
    n += 1
    _fails[key] = (n, time.time() + 60 if n >= 5 else 0)


def throttle_ok(key: str):
    _fails.pop(key, None)


def utc_iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
