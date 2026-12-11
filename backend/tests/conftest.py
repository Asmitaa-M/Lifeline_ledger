import os, sys, tempfile, uuid
from pathlib import Path
_tmp = tempfile.mkdtemp(prefix="ll_test_")
os.environ["LL_DATABASE_URL"] = f"sqlite:///{_tmp}/test.db"   # isolated DB + keys: tests never touch real data
os.environ["LL_KEYS_DIR"] = f"{_tmp}/keys"
os.environ["LL_AUTO_SEED"] = "1"
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import pytest
from fastapi.testclient import TestClient
from main import app
from security import new_keypair, sign_bytes, HASH_GENESIS
from services.conflict_detector import compute_event_hash

PW = "Demo@1234"


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:
        yield c


def login(client, user):
    r = client.post("/api/auth/login", json={"username": user, "password": PW})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="session")
def H(client):
    return {u: login(client, u) for u in ("admin", "coord_a", "volunteer_a1", "volunteer_a2", "volunteer_b1", "auditor")}


class SimDevice:
    """A simulated phone: own Ed25519 key, local hash chain. Mirrors frontend/src/services/offline.js."""
    def __init__(self, client, headers, device_id=None):
        self.client, self.h = client, headers
        self.id = device_id or "DEV-T-" + uuid.uuid4().hex[:8]
        self.seed, self.pub = new_keypair()
        self.counter, self.head, self.events = 0, HASH_GENESIS, []
        r = client.post("/api/devices/register", json={"device_id": self.id, "public_key": self.pub}, headers=headers)
        assert r.status_code == 201, r.text

    def redeem(self, token_id, camp, volunteer, ts="2026-12-07T10:00:00Z"):
        self.counter += 1
        ev = {"event_id": "EV-" + uuid.uuid4().hex[:16], "token_id": token_id, "device_id": self.id, "volunteer_id": volunteer,
              "camp_id": camp, "ts": ts, "counter": self.counter, "prev_hash": self.head, "verification": "OFFLINE_CACHED"}
        ev["hash"] = compute_event_hash(ev)
        ev["signature"] = sign_bytes(self.seed, bytes.fromhex(ev["hash"]))
        self.head = ev["hash"]
        self.events.append(ev)
        return ev

    def sync(self, events=None):
        r = self.client.post("/api/sync/upload", json={"device_id": self.id, "events": events if events is not None else self.events}, headers=self.h)
        assert r.status_code == 200, r.text
        return r.json()


def new_household(client, headers, name, camp="CAMP-A", area="Velachery", size=4, **extra):
    extra.setdefault("force", True)   # test helper: the volunteer confirms "different family" (duplicate flow is tested explicitly)
    return client.post("/api/households", json={"ref_name": name, "size": size, "area": area, "camp_code": camp, **extra}, headers=headers)


def issue(client, headers, hid, **kw):
    r = client.post("/api/tokens/issue", json={"household_id": hid, **kw}, headers=headers)
    assert r.status_code == 201, r.text
    return r.json()
