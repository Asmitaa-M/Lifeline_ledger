"""Synchronisation core: verify device events, keep the hash chain, detect conflicts, update stock.

Rules (see README "Security model"):
 * Original events are NEVER deleted or overwritten. Chain forks are stored as 'rejected'; forged/corrupt events
   (bad hash or signature) are logged in the hash-chained audit log so they cannot block the genuine event.
 * Uploads are idempotent: the same event_id twice returns 'duplicate_upload'.
 * A second redemption of a token is NOT rejected - supplies physically left the camp - it is
   recorded as a conflict so humans can investigate, and stock is reduced for it.
 * Device clocks are untrusted: 'ts' is stored as claimed, and received_at is the server's own time.
"""
import json
from datetime import datetime, timezone
from sqlalchemy.orm import Session
import models
from security import canonical, sha256_hex, verify_sig
from services.audit_log import append_audit

BODY_FIELDS = ["event_id", "token_id", "device_id", "volunteer_id", "camp_id", "ts", "counter", "prev_hash", "verification"]


def event_body(ev: dict) -> dict:
    body = {k: ev[k] for k in BODY_FIELDS}
    body["v"] = 1
    return body


def compute_event_hash(ev: dict) -> str:
    return sha256_hex(canonical(event_body(ev)))


def _next_conflict_code(db: Session) -> str:
    last = db.query(models.Conflict).order_by(models.Conflict.id.desc()).first()
    return f"CF-{(last.id if last else 0) + 1:04d}"


def _add_conflict(db, ctype, token_id, event_ids, device_ids, detail):
    c = models.Conflict(conflict_code=_next_conflict_code(db), type=ctype, token_id=token_id,
                        event_ids=json.dumps(event_ids), device_ids=json.dumps(sorted(set(device_ids))), detail=detail)
    db.add(c)
    db.flush()
    return c


def _parse_ts(ts: str):
    try:
        return datetime.fromisoformat(ts.replace("Z", "+00:00"))
    except ValueError:
        return None


def _store(db, ev, device, status, reason=None, token=None):
    r = models.Redemption(
        event_id=ev["event_id"], token_id=token.token_id if token else None, token_ref=ev["token_id"],
        device_id=device.device_id, volunteer_code=ev["volunteer_id"], camp_code=ev["camp_id"],
        package_code=token.package_code if token else None, quantity=token.quantity if token else 0,
        event_ts=ev["ts"], counter=ev["counter"], prev_hash=ev["prev_hash"], event_hash=ev["hash"],
        signature=ev["signature"], verification=ev["verification"], sync_status=status, reject_reason=reason)
    db.add(r)
    db.flush()
    return r


def process_event(db: Session, device: models.DeviceKey, ev: dict, actor: str) -> dict:
    res = {"event_id": ev["event_id"], "counter": ev["counter"]}
    existing = db.query(models.Redemption).filter_by(event_id=ev["event_id"]).first()
    if existing:                                   # idempotency: same event_id AND same hash = harmless re-upload
        if existing.event_hash == ev["hash"]:
            return {**res, "status": "duplicate_upload", "stored_status": existing.sync_status}
        append_audit(db, "EVENT_REJECTED", actor, {"event_id": ev["event_id"], "reason": "EVENT_ID_REUSE", "claimed_hash": ev["hash"]})
        return {**res, "status": "rejected", "reason": "EVENT_ID_REUSE"}

    if ev["device_id"] != device.device_id or ev["volunteer_id"] != device.volunteer_code:
        return {**res, "status": "rejected", "reason": "DEVICE_OR_VOLUNTEER_MISMATCH"}

    if device.status != "active":
        _store(db, ev, device, "rejected", "DEVICE_REVOKED")
        return {**res, "status": "rejected", "reason": "DEVICE_REVOKED"}

    # 1. integrity: hash + signature (proves this device wrote exactly these bytes)
    if compute_event_hash(ev) != ev["hash"]:
        # Not stored as a redemption (a forged copy must not block the genuine event with the same ID);
        # the evidence is preserved in the tamper-evident audit log instead.
        append_audit(db, "EVENT_REJECTED", actor, {"event_id": ev["event_id"], "device": device.device_id, "reason": "HASH_MISMATCH", "claimed_hash": ev["hash"]})
        return {**res, "status": "rejected", "reason": "HASH_MISMATCH"}
    if not verify_sig(device.public_key, bytes.fromhex(ev["hash"]), ev["signature"]):
        append_audit(db, "EVENT_REJECTED", actor, {"event_id": ev["event_id"], "device": device.device_id, "reason": "BAD_SIGNATURE", "claimed_hash": ev["hash"]})
        return {**res, "status": "rejected", "reason": "BAD_SIGNATURE"}

    # 2. chain continuity: counter must be head+1 and prev_hash must equal the head
    if ev["counter"] > device.chain_counter + 1:
        return {**res, "status": "deferred", "reason": "GAP_UPLOAD_EARLIER_EVENTS_FIRST"}
    if ev["counter"] != device.chain_counter + 1 or ev["prev_hash"] != device.chain_head:
        _store(db, ev, device, "rejected", "CHAIN_FORK")
        c = _add_conflict(db, "CHAIN_FORK", ev["token_id"], [ev["event_id"]], [device.device_id],
                          f"Device {device.device_id} sent counter {ev['counter']} but server chain head is {device.chain_counter}.")
        append_audit(db, "CONFLICT_CREATED", actor, {"conflict": c.conflict_code, "type": "CHAIN_FORK"})
        return {**res, "status": "rejected", "reason": "CHAIN_FORK", "conflict_id": c.conflict_code}
    device.chain_counter, device.chain_head = ev["counter"], ev["hash"]

    # 3. business checks against the authoritative token record
    token = db.query(models.Token).filter_by(token_id=ev["token_id"]).first()
    if not token:
        _store(db, ev, device, "rejected", "UNKNOWN_TOKEN")
        append_audit(db, "EVENT_REJECTED", actor, {"event_id": ev["event_id"], "reason": "UNKNOWN_TOKEN"})
        return {**res, "status": "rejected", "reason": "UNKNOWN_TOKEN"}

    issues = []   # (type, detail)
    vol = db.query(models.Volunteer).filter_by(volunteer_code=device.volunteer_code).first()
    if vol and vol.camp_code != ev["camp_id"]:   # a device cannot silently draw down another camp's stock
        issues.append(("WRONG_CAMP", f"Volunteer {vol.volunteer_code} is assigned to {vol.camp_code} but reported camp {ev['camp_id']}."))
    if ev["camp_id"] != token.camp_code:
        issues.append(("WRONG_CAMP", f"Token is bound to {token.camp_code} but redeemed at {ev['camp_id']}."))
    key = db.query(models.Revocation).filter_by(kind="KEY", ref_id=token.key_id).first()
    if token.status == "revoked" or key:
        issues.append(("REVOKED_TOKEN", "Token or its issuing key was revoked before this event reached the server."))
    ts = _parse_ts(ev["ts"])
    if ts and ts.tzinfo and ts > token.valid_until.replace(tzinfo=timezone.utc):
        issues.append(("EXPIRED", "Device clock says the token had expired (device clock is untrusted)."))

    prior = db.query(models.Redemption).filter(
        models.Redemption.token_id == token.token_id,
        models.Redemption.sync_status.in_(["accepted", "conflict"])).order_by(models.Redemption.id).all()

    rec = _store(db, ev, device, "accepted", None, token)
    conflict_ids = []
    if prior:
        ids = [p.event_id for p in prior] + [ev["event_id"]]
        devs = [p.device_id for p in prior] + [device.device_id]
        open_c = db.query(models.Conflict).filter_by(type="DOUBLE_REDEMPTION", token_id=token.token_id, status="open").first()
        if open_c:                                  # extend the existing conflict, keep every event id
            open_c.event_ids = json.dumps(ids)
            open_c.device_ids = json.dumps(sorted(set(devs)))
            open_c.detail = f"Token redeemed {len(ids)} times by devices {', '.join(sorted(set(devs)))}."
            c = open_c
        else:
            same = len(set(devs)) == 1
            c = _add_conflict(db, "DOUBLE_REDEMPTION", token.token_id, ids, devs,
                              f"Token redeemed {len(ids)} times" + (" by the SAME device (possible tampering)." if same else
                              f" by different devices ({', '.join(sorted(set(devs)))}) - likely a copied voucher while offline."))
        conflict_ids.append(c.conflict_code)
        append_audit(db, "CONFLICT_CREATED", actor, {"conflict": c.conflict_code, "type": "DOUBLE_REDEMPTION", "token": token.token_id})
    for ctype, detail in issues:
        c = _add_conflict(db, ctype, token.token_id, [ev["event_id"]], [device.device_id], detail)
        conflict_ids.append(c.conflict_code)
        append_audit(db, "CONFLICT_CREATED", actor, {"conflict": c.conflict_code, "type": ctype, "token": token.token_id})

    rec.sync_status = "conflict" if conflict_ids else "accepted"
    if token.status == "issued":
        token.status = "redeemed"

    # 4. stock: goods physically left the camp, so every chain-valid event on a real token counts
    st = db.query(models.Stock).filter_by(camp_code=ev["camp_id"], package_code=token.package_code).first()
    if not st:
        st = models.Stock(camp_code=ev["camp_id"], package_code=token.package_code, allocated=0, distributed=0)
        db.add(st)
    st.distributed += token.quantity

    append_audit(db, "REDEMPTION_SYNCED", actor, {"event_id": ev["event_id"], "token": token.token_id, "status": rec.sync_status})
    out = {**res, "status": rec.sync_status}
    if conflict_ids:
        out["conflict_id"] = conflict_ids[0]
        out["conflicts"] = conflict_ids
    return out


def process_confirmation(db: Session, c: dict, actor: str) -> dict:
    res = {"event_id": c["event_id"]}
    if not db.query(models.Redemption).filter_by(event_id=c["event_id"]).first():
        return {**res, "status": "deferred", "reason": "REDEMPTION_NOT_SYNCED_YET"}
    if db.query(models.HandoverConfirmation).filter_by(event_id=c["event_id"]).first():
        return {**res, "status": "duplicate_upload"}
    db.add(models.HandoverConfirmation(event_id=c["event_id"], method=c["method"], pin_hash=c.get("pin_hash"),
                                       witness_name=c.get("witness_name"), confirmed_at=c["confirmed_at"]))
    append_audit(db, "HANDOVER_CONFIRMED", actor, {"event_id": c["event_id"], "method": c["method"]})
    return {**res, "status": "accepted"}
