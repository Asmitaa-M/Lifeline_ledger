from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session
from database import get_db
import models
from security import require_roles, canonical, verify_sig, sha256_hex, HASH_GENESIS, root_public, fingerprint
from services.audit_log import append_audit, verify_audit_chain
from services.conflict_detector import compute_event_hash
from services.merkle import merkle_root, merkle_proof
from routes.stock import reconcile_rows

router = APIRouter(prefix="/api/audit", tags=["audit"])
public = APIRouter(prefix="/api/public", tags=["public"])
READERS = ("admin", "auditor")


def _batch_leaves(db, batch_no):
    reds = db.query(models.Redemption).filter_by(merkle_batch=batch_no).order_by(models.Redemption.id).all()
    return reds, [r.event_hash for r in reds]


@router.get("/events")
def audit_events(limit: int = 100, user=Depends(require_roles(*READERS)), db: Session = Depends(get_db)):
    rows = db.query(models.AuditEvent).order_by(models.AuditEvent.id.desc()).limit(min(limit, 500)).all()
    return [{"id": e.id, "type": e.event_type, "actor": e.actor, "details": e.details, "hash": e.hash,
             "prev_hash": e.prev_hash, "at": e.created_at} for e in rows]


@router.get("/verify")
def verify_all(user=Depends(require_roles(*READERS)), db: Session = Depends(get_db)):
    """Re-verify everything from scratch: server audit chain, every device chain (hash+signature+links),
    every Merkle root, and stock reconciliation."""
    devices, all_ok = [], True
    for d in db.query(models.DeviceKey).all():
        prev, n, broken = HASH_GENESIS, 0, None
        reds = db.query(models.Redemption).filter(models.Redemption.device_id == d.device_id,
                                                  models.Redemption.sync_status != "rejected").order_by(models.Redemption.counter).all()
        for r in reds:
            ev = {"event_id": r.event_id, "token_id": r.token_ref, "device_id": r.device_id, "volunteer_id": r.volunteer_code,
                  "camp_id": r.camp_code, "ts": r.event_ts, "counter": r.counter, "prev_hash": r.prev_hash, "verification": r.verification}
            n += 1
            if (r.prev_hash != prev or compute_event_hash(ev) != r.event_hash
                    or not verify_sig(d.public_key, bytes.fromhex(r.event_hash), r.signature)):
                broken = r.event_id
                break
            prev = r.event_hash
        devices.append({"device_id": d.device_id, "events": n, "ok": broken is None, "broken_at": broken})
        all_ok &= broken is None
    merkle = []
    for m in db.query(models.MerkleRoot).order_by(models.MerkleRoot.batch_no).all():
        _, leaves = _batch_leaves(db, m.batch_no)
        ok = merkle_root(leaves) == m.root and len(leaves) == m.leaf_count
        merkle.append({"batch_no": m.batch_no, "root": m.root, "leaves": m.leaf_count, "ok": ok})
        all_ok &= ok
    chain = verify_audit_chain(db)
    stock = reconcile_rows(db)
    stock_bad = [r for r in stock if "STOCK_REDEMPTION_MISMATCH" in r["flags"] or "NEGATIVE_STOCK" in r["flags"]]
    all_ok = all_ok and chain["ok"] and not stock_bad
    return {"ok": all_ok, "audit_chain": chain, "device_chains": devices, "merkle": merkle,
            "stock_mismatches": [{"camp": r["camp_code"], "flags": r["flags"]} for r in stock_bad],
            "explain": "Hashes and signatures prove records were not altered after being written. They do not prove the original data was truthful."}


@router.post("/merkle/commit", status_code=201)
def commit_merkle(user=Depends(require_roles("admin")), db: Session = Depends(get_db)):
    reds = db.query(models.Redemption).filter(models.Redemption.merkle_batch.is_(None),
                                              models.Redemption.sync_status != "rejected").order_by(models.Redemption.id).all()
    if not reds:
        raise HTTPException(409, "No new events to commit")
    batch = (db.query(func.max(models.MerkleRoot.batch_no)).scalar() or 0) + 1
    root = merkle_root([r.event_hash for r in reds])
    for r in reds:
        r.merkle_batch = batch
    db.add(models.MerkleRoot(batch_no=batch, root=root, leaf_count=len(reds), committed_by=user.username))
    append_audit(db, "MERKLE_COMMITTED", user.username, {"batch": batch, "root": root, "leaves": len(reds)})
    db.commit()
    return {"batch_no": batch, "root": root, "leaf_count": len(reds)}


@router.get("/merkle")
def list_merkle(user=Depends(require_roles(*READERS)), db: Session = Depends(get_db)):
    return merkle_list(db)


def merkle_list(db):
    return [{"batch_no": m.batch_no, "root": m.root, "leaf_count": m.leaf_count, "created_at": m.created_at.isoformat()}
            for m in db.query(models.MerkleRoot).order_by(models.MerkleRoot.batch_no.desc()).all()]


def proof_for(db, event_hash):
    r = db.query(models.Redemption).filter_by(event_hash=event_hash).first()
    if not r or r.merkle_batch is None:
        raise HTTPException(404, "Event not found or not yet committed to a Merkle batch")
    _, leaves = _batch_leaves(db, r.merkle_batch)
    m = db.query(models.MerkleRoot).filter_by(batch_no=r.merkle_batch).one()
    return {"leaf": event_hash, "batch_no": m.batch_no, "root": m.root, "proof": merkle_proof(leaves, leaves.index(event_hash)),
            "note": "Verify in your browser: the proof shows this record was committed unchanged. It does not prove the record was truthful."}


@router.get("/merkle/proof/{event_hash}")
def merkle_proof_route(event_hash: str, user=Depends(require_roles(*READERS)), db: Session = Depends(get_db)):
    return proof_for(db, event_hash)


# ---------------- PUBLIC (no login, aggregate only, no personal data) ----------------
@public.get("/audit")
def public_audit(db: Session = Depends(get_db)):
    rows = reconcile_rows(db)
    return {"simulated_data_notice": "Demonstration data is fictional.",
            "totals": {"kits_allocated": sum(r["allocated"] for r in rows), "kits_distributed": sum(r["distributed"] for r in rows),
                       "households_registered": db.query(models.Household).count(),
                       "open_conflicts": db.query(models.Conflict).filter_by(status="open").count(),
                       "resolved_conflicts": db.query(models.Conflict).filter_by(status="resolved").count()},
            "by_camp": [{"camp_code": r["camp_code"], "allocated": r["allocated"], "distributed": r["distributed"]} for r in rows],
            "integrity": verify_audit_chain(db), "merkle_roots": merkle_list(db),
            "root_key_fingerprint": fingerprint(root_public()),
            "limits": "A Merkle root proves integrity of committed records, not truthfulness of the original data."}


@public.get("/audit/proof/{event_hash}")
def public_proof(event_hash: str, db: Session = Depends(get_db)):
    if len(event_hash) != 64:
        raise HTTPException(422, "event hash must be 64 hex chars")
    return proof_for(db, event_hash)


@public.get("/receipt/{event_id}")
def public_receipt(event_id: str, db: Session = Depends(get_db)):
    """Receipt for a beneficiary. Event IDs are random; response has no names or contact data."""
    r = db.query(models.Redemption).filter_by(event_id=event_id).first()
    if not r or r.sync_status == "rejected":
        raise HTTPException(404, "Receipt not found (it may not be synchronised yet)")
    t = db.query(models.Token).filter_by(token_id=r.token_id).first()
    c = db.query(models.HandoverConfirmation).filter_by(event_id=event_id).first()
    camp = db.query(models.Camp).filter_by(code=r.camp_code).first()
    return {"event_id": r.event_id, "token_id": r.token_id, "household_id": t.household_id if t else None,
            "package": r.package_code, "quantity": r.quantity, "camp_code": r.camp_code, "camp_name": camp.name if camp else None,
            "event_ts": r.event_ts, "event_hash": r.event_hash, "status": r.sync_status,
            "confirmation": c.method if c else None,
            "note": "Confirmation is supporting evidence, not absolute proof that supplies were physically received."}
