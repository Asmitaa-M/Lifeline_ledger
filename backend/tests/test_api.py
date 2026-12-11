"""Lifeline Ledger backend tests. All data is fictional. Run: pytest -v"""
import copy, json
from datetime import datetime, timedelta, timezone
from conftest import SimDevice, new_household, issue
from security import verify_sig, canonical, sign_with_delegate, utc_iso


# 1 ---------------------------------------------------------------- registration
def test_01_register_household_success(client, H):
    r = new_household(client, H["volunteer_a1"], "Test Alpha family", contact="9876543210", special_needs="ELDERLY")
    assert r.status_code == 201
    d = r.json()
    assert d["household_id"].startswith("HH-") and d["contact_hint"] == "10"
    assert "contact_hash" not in d and "9876543210" not in json.dumps(d)       # minimal PII exposure


def test_02_register_household_invalid(client, H):
    h = H["volunteer_a1"]
    assert new_household(client, h, "X", size=3).status_code == 422                  # name too short
    assert new_household(client, h, "Valid Name", size=0).status_code == 422         # bad size
    assert new_household(client, h, "Valid Name", contact="abc").status_code == 422  # bad phone
    assert new_household(client, h, "Valid Name", special_needs="BOGUS").status_code == 422
    assert new_household(client, h, "<script>", size=2).status_code == 422
    assert new_household(client, h, "Other Camp family", camp="CAMP-B").status_code == 403  # outside own camp


def test_02b_duplicate_candidates_need_human_review(client, H):
    h = H["volunteer_a1"]
    assert new_household(client, h, "Bharat Dup family", size=5, force=False).status_code == 201
    r = new_household(client, h, "Bharat Dup family", size=5, force=False)
    assert r.status_code == 409 and r.json()["detail"]["candidates"]                  # flagged, not silently rejected
    r2 = new_household(client, h, "Bharat Dup family", size=5, force=True)             # genuine second family
    assert r2.status_code == 201 and r2.json()["needs_review"] is True


# 3 4 5 6 ------------------------------------------------------------------ vouchers
def test_03_04_token_generation_and_signature(client, H):
    hid = new_household(client, H["volunteer_a1"], "Token Tester family").json()["household_id"]
    t = issue(client, H["volunteer_a1"], hid)
    env = t["envelope"]
    assert env["p"]["assigned_camp"] == "CAMP-A" and env["p"]["version"] == 1
    keys = client.get("/api/keys", headers=H["volunteer_a1"]).json()
    assert "seed" not in json.dumps(keys) and "private" not in json.dumps(keys).lower()
    root, dele = keys["root"]["public_key"], next(d for d in keys["delegates"] if d["key_id"] == env["k"])
    assert verify_sig(root, dele["cert_payload"].encode(), dele["cert_signature"])         # root vouches for delegate
    assert verify_sig(dele["public_key"], canonical(env["p"]), env["s"])                   # independent verification
    v = client.post("/api/tokens/verify", json={"envelope": env}, headers=H["volunteer_a1"]).json()
    assert v["valid"] and v["code"] == "OK"
    assert client.post("/api/tokens/issue", json={"household_id": hid}, headers=H["volunteer_a1"]).status_code == 409  # one kit per household


def test_05_modified_qr_rejected(client, H):
    hid = new_household(client, H["volunteer_a1"], "Tamper Tester family").json()["household_id"]
    env = issue(client, H["volunteer_a1"], hid)["envelope"]
    bad = copy.deepcopy(env); bad["p"]["quantity"] = 5
    v = client.post("/api/tokens/verify", json={"envelope": bad}, headers=H["volunteer_a1"]).json()
    assert not v["valid"] and v["code"] == "BAD_SIGNATURE"
    bad2 = copy.deepcopy(env); bad2["s"] = "0" * 128
    assert client.post("/api/tokens/verify", json={"envelope": bad2}, headers=H["volunteer_a1"]).json()["code"] == "BAD_SIGNATURE"
    assert client.post("/api/tokens/verify", json={"envelope": {"x": 1}}, headers=H["volunteer_a1"]).json()["code"] == "MALFORMED"


def test_06_expired_voucher_rejected(client, H):
    payload = {"token_id": "LL-EXPIRED", "household_id": "HH-0001", "package": "FLOOD_RELIEF_KIT", "quantity": 1, "assigned_camp": "CAMP-A",
               "issued_at": "2026-01-01T00:00:00Z", "valid_until": utc_iso(datetime.now(timezone.utc) - timedelta(days=1)),
               "issuer": "KEY-2026-01", "version": 1}
    env = {"v": 1, "p": payload, "s": sign_with_delegate("KEY-2026-01", canonical(payload)), "k": "KEY-2026-01"}   # genuine signature, but old
    v = client.post("/api/tokens/verify", json={"envelope": env}, headers=H["volunteer_a1"]).json()
    assert not v["valid"] and v["code"] == "EXPIRED"


# 7 8 9 10 11 12 13 ---------------------------------------------------------- sync
def _voucher(client, H, name, who="volunteer_a1"):
    hid = new_household(client, H[who], name).json()["household_id"]
    return issue(client, H[who], hid)


def test_07_wrong_camp_flagged_on_sync(client, H):
    t = _voucher(client, H, "Wrong Camp family")
    dev = SimDevice(client, H["volunteer_b1"])
    dev.redeem(t["token_id"], "CAMP-B", "VOL-B1")                    # camp-A voucher used at camp B
    res = dev.sync()["results"][0]
    assert res["status"] == "conflict"
    cs = client.get("/api/conflicts", headers=H["admin"]).json()
    assert any(c["type"] == "WRONG_CAMP" and c["token_id"] == t["token_id"] for c in cs)


def test_09_10_offline_redemption_then_sync_updates_stock(client, H):
    before = {r["camp_code"]: r for r in client.get("/api/stock", headers=H["admin"]).json()}["CAMP-A"]["distributed"]
    t = _voucher(client, H, "Offline Sync family")
    dev = SimDevice(client, H["volunteer_a1"])
    dev.redeem(t["token_id"], "CAMP-A", "VOL-A1")                    # created with no network use
    out = dev.sync()
    assert out["summary"] == {"accepted": 1} and out["chain_counter"] == 1
    after = {r["camp_code"]: r for r in client.get("/api/stock", headers=H["admin"]).json()}["CAMP-A"]["distributed"]
    assert after == before + 1
    assert client.get(f"/api/tokens/{t['token_id']}", headers=H["volunteer_a1"]).json()["status"] == "redeemed"


def test_11_duplicate_event_upload_is_idempotent(client, H):
    t = _voucher(client, H, "Idempotent family")
    dev = SimDevice(client, H["volunteer_a1"])
    ev = dev.redeem(t["token_id"], "CAMP-A", "VOL-A1")
    assert dev.sync()["results"][0]["status"] == "accepted"
    again = dev.sync()
    assert again["results"][0]["status"] == "duplicate_upload"
    reds = [r for r in client.get("/api/redemptions", headers=H["admin"]).json() if r["event_id"] == ev["event_id"]]
    assert len(reds) == 1                                               # stored exactly once


def test_12_double_redemption_conflict_two_devices(client, H):
    t = _voucher(client, H, "Copied Voucher family")
    d1, d2 = SimDevice(client, H["volunteer_a1"]), SimDevice(client, H["volunteer_a2"])
    e1 = d1.redeem(t["token_id"], "CAMP-A", "VOL-A1", "2026-12-07T09:00:00Z")
    e2 = d2.redeem(t["token_id"], "CAMP-A", "VOL-A2", "2026-12-07T09:05:00Z")   # same copied voucher, other offline phone
    assert d1.sync()["results"][0]["status"] == "accepted"
    r2 = d2.sync()["results"][0]
    assert r2["status"] == "conflict" and r2["conflict_id"]
    c = next(c for c in client.get("/api/conflicts?status=open", headers=H["admin"]).json() if c["token_id"] == t["token_id"])
    assert c["type"] == "DOUBLE_REDEMPTION" and len(c["events"]) == 2
    assert {e["event_id"] for e in c["events"]} == {e1["event_id"], e2["event_id"]}   # nothing deleted
    assert set(c["device_ids"]) == {d1.id, d2.id}                                      # attribution
    # a third redemption extends the same conflict instead of creating noise
    d3 = SimDevice(client, H["volunteer_a1"])
    d3.redeem(t["token_id"], "CAMP-A", "VOL-A1")
    d3.sync()
    c = next(c for c in client.get("/api/conflicts?status=open", headers=H["admin"]).json() if c["token_id"] == t["token_id"])
    assert len(c["events"]) == 3
    # only admin resolves; original events remain
    assert client.post(f"/api/conflicts/{c['conflict_code']}/resolve", json={"resolution": "x" * 5}, headers=H["volunteer_a1"]).status_code == 403
    assert client.post(f"/api/conflicts/{c['conflict_code']}/resolve", json={"resolution": "Checked with camp log"}, headers=H["admin"]).status_code == 200


def test_08_same_device_replay_detected(client, H):
    t = _voucher(client, H, "Same Device family")
    d = SimDevice(client, H["volunteer_a1"])
    d.redeem(t["token_id"], "CAMP-A", "VOL-A1"); d.redeem(t["token_id"], "CAMP-A", "VOL-A1")   # a tampered client skipping its local check
    out = d.sync()
    assert out["summary"] == {"accepted": 1, "conflict": 1}


def test_13_hash_chain_integrity(client, H):
    t1, t2, t3 = (_voucher(client, H, f"Chain {i} family") for i in range(3))
    d = SimDevice(client, H["volunteer_a1"])
    e1 = d.redeem(t1["token_id"], "CAMP-A", "VOL-A1"); e2 = d.redeem(t2["token_id"], "CAMP-A", "VOL-A1")
    # (a) out-of-order upload: event 2 alone is deferred (gap), not lost
    assert d.sync([e2])["results"][0]["status"] == "deferred"
    assert d.sync([e1, e2])["summary"] == {"accepted": 2}
    # (b) forged signature
    e3 = d.redeem(t3["token_id"], "CAMP-A", "VOL-A1")
    forged = dict(e3, signature="1" * 128)
    assert d.sync([forged])["results"][0]["reason"] == "BAD_SIGNATURE"
    # (c) altered content with old signature -> hash mismatch
    altered = dict(e3, camp_id="CAMP-B")
    assert d.sync([altered])["results"][0]["reason"] == "HASH_MISMATCH"
    # (d) fork: a second event reusing counter 2
    fork = SimDevice.__new__(SimDevice); fork.__dict__.update(d.__dict__); fork.counter, fork.head = 1, e1["hash"]
    e_fork = fork.redeem(t3["token_id"], "CAMP-A", "VOL-A1")
    r = d.sync([e_fork])["results"][0]
    assert r["status"] == "rejected" and r["reason"] == "CHAIN_FORK"
    # genuine e3 still accepted afterwards
    assert d.sync([e3])["results"][0]["status"] == "accepted"
    # (e) server-side verification passes, then fails after someone edits the database
    assert client.get("/api/audit/verify", headers=H["admin"]).json()["device_chains"]
    from database import SessionLocal
    import models
    with SessionLocal() as db:
        row = db.query(models.Redemption).filter_by(event_id=e1["event_id"]).one()
        row.camp_code = "CAMP-C"  # camp_code is part of the hashed body, so the edit is detected
        db.commit()
    rep = client.get("/api/audit/verify", headers=H["admin"]).json()
    assert rep["ok"] is False and any(not x["ok"] for x in rep["device_chains"])
    with SessionLocal() as db:   # restore so later tests are unaffected
        db.query(models.Redemption).filter_by(event_id=e1["event_id"]).one().camp_code = "CAMP-A"
        db.commit()
    assert client.get("/api/audit/verify", headers=H["admin"]).json()["ok"] is True


def test_13b_merkle_commit_and_proof(client, H):
    r = client.post("/api/audit/merkle/commit", headers=H["admin"])
    assert r.status_code == 201
    assert client.post("/api/audit/merkle/commit", headers=H["admin"]).status_code == 409   # nothing new
    ev = next(e for e in client.get("/api/redemptions?limit=500", headers=H["admin"]).json() if e["merkle_batch"])
    p = client.get(f"/api/public/audit/proof/{ev['event_hash']}").json()
    from services.merkle import verify_proof
    assert p["root"] in {m["root"] for m in client.get("/api/public/audit").json()["merkle_roots"]}
    assert verify_proof(p["leaf"], p["proof"], p["root"])
    assert not verify_proof("f" * 64, p["proof"], p["root"])
    assert client.get("/api/audit/verify", headers=H["admin"]).json()["merkle"][0]["ok"]


# 14 ---------------------------------------------------------------------- stock
def test_14_stock_reconciliation(client, H):
    rows = client.get("/api/stock/reconcile", headers=H["admin"]).json()["rows"]
    a = next(r for r in rows if r["camp_code"] == "CAMP-A")
    assert a["distributed"] == a["redemption_total"]                              # stock matches redemptions
    assert a["duplicate_excess"] >= 1 and "DUPLICATE_REDEMPTION_LEAKAGE" in a["flags"]
    assert client.put("/api/stock/allocate", json={"camp_code": "CAMP-A", "quantity": 1}, headers=H["admin"]).status_code == 200
    a = next(r for r in client.get("/api/stock/reconcile", headers=H["admin"]).json()["rows"] if r["camp_code"] == "CAMP-A")
    assert "DISTRIBUTION_EXCEEDS_ALLOCATION" in a["flags"] and a["remaining"] < 0
    client.put("/api/stock/allocate", json={"camp_code": "CAMP-A", "quantity": 260}, headers=H["admin"])
    # tampering with stock directly is caught as a mismatch
    from database import SessionLocal
    import models
    with SessionLocal() as db:
        s = db.query(models.Stock).filter_by(camp_code="CAMP-C").one(); s.distributed = 50; db.commit()
    c = next(r for r in client.get("/api/stock/reconcile", headers=H["admin"]).json()["rows"] if r["camp_code"] == "CAMP-C")
    assert "STOCK_REDEMPTION_MISMATCH" in c["flags"]
    with SessionLocal() as db:
        s = db.query(models.Stock).filter_by(camp_code="CAMP-C").one(); s.distributed = 0; db.commit()


def test_14b_allocation_is_explainable_and_advisory(client, H):
    d = client.get("/api/stock/allocation", headers=H["admin"]).json()
    top = d["recommendations"][0]
    assert top["camp_code"] == "CAMP-B" and top["requires_human_approval"] and top["explanation"]
    assert abs(sum(top["breakdown"].values()) - top["priority_score"]) < 0.2
    assert client.post("/api/stock/allocation/approve", json={"camp_code": "CAMP-B", "quantity": 10}, headers=H["coord_a"]).status_code == 403


# 15 ----------------------------------------------------------------- access control
def test_15_role_based_access(client, H):
    assert client.get("/api/camps").status_code == 401
    assert client.get("/api/dashboard/summary", headers={"Authorization": "Bearer junk"}).status_code == 401
    assert client.get("/api/dashboard/summary", headers=H["volunteer_a1"]).status_code == 403
    assert client.get("/api/conflicts", headers=H["volunteer_a1"]).status_code == 403
    assert client.get("/api/households", headers=H["auditor"]).status_code == 403          # auditor: no personal data
    assert client.post("/api/households", json={"ref_name": "Aud Test", "size": 2, "area": "Velachery", "camp_code": "CAMP-A"}, headers=H["auditor"]).status_code == 403
    assert client.put("/api/stock/allocate", json={"camp_code": "CAMP-A", "quantity": 999}, headers=H["coord_a"]).status_code == 403
    assert client.put("/api/stock/allocate", json={"camp_code": "CAMP-A", "quantity": 999}, headers=H["volunteer_a1"]).status_code == 403
    assert client.post("/api/keys/rotate", headers=H["coord_a"]).status_code == 403
    assert client.post("/api/audit/merkle/commit", headers=H["auditor"]).status_code == 403
    # camp scoping
    hid_b = new_household(client, H["volunteer_b1"], "Camp B scoped family", camp="CAMP-B", area="Tondiarpet").json()["household_id"]
    assert client.post("/api/tokens/issue", json={"household_id": hid_b}, headers=H["volunteer_a1"]).status_code == 403
    assert client.get(f"/api/households/{hid_b}", headers=H["volunteer_a1"]).status_code == 403
    assert all(h["camp_code"] == "CAMP-A" for h in client.get("/api/households", headers=H["coord_a"]).json())
    # auditor gets aggregates only
    a = client.get("/api/dashboard/auditor", headers=H["auditor"])
    assert a.status_code == 200
    txt = json.dumps(a.json())
    assert "family" not in txt and "HH-" not in txt and "EV-" not in txt
    pub = json.dumps(client.get("/api/public/audit").json())
    assert "family" not in pub and "HH-" not in pub
    # login: wrong password, and passwords are hashed in the DB
    assert client.post("/api/auth/login", json={"username": "admin", "password": "nope"}).status_code == 401
    from database import SessionLocal
    import models
    with SessionLocal() as db:
        assert all(u.password_hash.startswith("pbkdf2_sha256$") and "Demo@1234" not in u.password_hash for u in db.query(models.User))


def test_16_key_rotation_and_revocation(client, H):
    t = _voucher(client, H, "Key Rotation family")
    keys = client.post("/api/keys/rotate", headers=H["admin"]).json()
    assert [d["status"] for d in keys["delegates"]] == ["rotated", "active"]
    assert client.post("/api/tokens/verify", json={"envelope": t["envelope"]}, headers=H["admin"]).json()["valid"]   # old vouchers still verify
    t2 = _voucher(client, H, "After Rotation family")
    assert t2["key_id"] == keys["delegates"][-1]["key_id"]
    client.post(f"/api/keys/{t2['key_id']}/revoke", json={"reason": "key compromised drill"}, headers=H["admin"])
    assert client.post("/api/tokens/verify", json={"envelope": t2["envelope"]}, headers=H["admin"]).json()["code"] == "KEY_REVOKED"
    client.post(f"/api/tokens/{t['token_id']}/revoke", json={"reason": "issued in error"}, headers=H["admin"])
    assert client.post("/api/tokens/verify", json={"envelope": t["envelope"]}, headers=H["admin"]).json()["code"] == "TOKEN_REVOKED"
    bundle = client.get("/api/sync/bundle", headers=H["volunteer_a1"]).json()
    assert t["token_id"] in bundle["revoked_tokens"] and t2["key_id"] in bundle["keys"]["revoked_keys"]
    # with no active key, issuing is refused with a clear instruction; rotating restores service
    h = new_household(client, H["volunteer_a1"], "No Key family").json()["household_id"]
    r = client.post("/api/tokens/issue", json={"household_id": h}, headers=H["volunteer_a1"])
    assert r.status_code == 503 and "rotate" in r.json()["detail"].lower()
    client.post("/api/keys/rotate", headers=H["admin"])


def test_17_device_cannot_claim_another_camp(client, H):
    """A camp-A volunteer reporting camp B (to draw down B's stock / dodge the wrong-camp check) is flagged."""
    hid = new_household(client, H["volunteer_b1"], "Claim Camp family", camp="CAMP-B", area="Tondiarpet").json()["household_id"]
    t = issue(client, H["volunteer_b1"], hid)
    d = SimDevice(client, H["volunteer_a1"])
    d.redeem(t["token_id"], "CAMP-B", "VOL-A1")
    assert d.sync()["results"][0]["status"] == "conflict"
    cs = client.get("/api/conflicts", headers=H["admin"]).json()
    assert any(c["type"] == "WRONG_CAMP" and c["token_id"] == t["token_id"] and "assigned to CAMP-A" in c["detail"] for c in cs)


def test_18_forged_event_cannot_block_genuine_one(client, H):
    t = _voucher(client, H, "Poison Test family")
    d = SimDevice(client, H["volunteer_a1"])
    good = d.redeem(t["token_id"], "CAMP-A", "VOL-A1")
    evil = dict(good, signature="2" * 128)                          # same event_id, bad signature
    assert d.sync([evil])["results"][0]["reason"] == "BAD_SIGNATURE"
    assert d.sync([good])["results"][0]["status"] == "accepted"      # genuine event still accepted
    assert d.sync([dict(good, hash="a" * 64)])["results"][0]["reason"] == "EVENT_ID_REUSE"


def test_19_unusual_pattern_detector_and_camp_validation(client, H):
    from database import SessionLocal
    from routes.stock import unusual_patterns
    with SessionLocal() as db:
        flagged = unusual_patterns(db, per_hour_threshold=0)
    assert flagged and {"volunteer", "hour", "events"} <= set(flagged[0])
    bad = {"code": "CAMP-X", "name": "<img src=x onerror=alert(1)>", "area": "Test", "latitude": 13, "longitude": 80}
    assert client.post("/api/camps", json=bad, headers=H["admin"]).status_code == 422
    assert client.post("/api/camps", json=dict(bad, name="Clean Camp X"), headers=H["coord_a"]).status_code == 403
