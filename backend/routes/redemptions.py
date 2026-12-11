import json
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from database import get_db
import models, schemas
from security import require_roles
from services.audit_log import append_audit
from services.conflict_detector import process_confirmation

router = APIRouter(prefix="/api", tags=["redemptions"])
STAFF = ("admin", "coordinator", "volunteer")


def red_dict(r, conf=None, hh=None):
    return {"event_id": r.event_id, "token_id": r.token_ref, "household_id": hh, "device_id": r.device_id,
            "volunteer_code": r.volunteer_code, "camp_code": r.camp_code, "package": r.package_code, "quantity": r.quantity,
            "event_ts": r.event_ts, "counter": r.counter, "event_hash": r.event_hash, "prev_hash": r.prev_hash,
            "verification": r.verification, "status": r.sync_status, "reject_reason": r.reject_reason,
            "received_at": r.received_at.isoformat() if r.received_at else None, "merkle_batch": r.merkle_batch,
            "confirmation": conf}


@router.get("/redemptions")
def list_redemptions(status: str = "", limit: int = 200, user=Depends(require_roles(*STAFF)), db: Session = Depends(get_db)):
    q = db.query(models.Redemption)
    if user.role != "admin":
        q = q.filter(models.Redemption.camp_code == user.camp_code)
    if status:
        q = q.filter(models.Redemption.sync_status == status)
    rows = q.order_by(models.Redemption.id.desc()).limit(min(limit, 500)).all()
    confs = {c.event_id: c.method for c in db.query(models.HandoverConfirmation).all()}
    toks = {t.token_id: t.household_id for t in db.query(models.Token).all()}
    return [red_dict(r, confs.get(r.event_id), toks.get(r.token_id)) for r in rows]


@router.post("/redemptions/{event_id}/confirm")
def confirm(event_id: str, body: schemas.ConfirmIn, user=Depends(require_roles(*STAFF)), db: Session = Depends(get_db)):
    """Online path for handover confirmation (offline path goes through /api/sync/upload)."""
    if body.event_id != event_id:
        raise HTTPException(400, "event_id mismatch")
    r = db.query(models.Redemption).filter_by(event_id=event_id).first()
    if not r:
        raise HTTPException(404, "Redemption not synced yet")
    if user.role != "admin" and r.camp_code != user.camp_code:
        raise HTTPException(403, "Not your camp")
    res = process_confirmation(db, body.model_dump(), user.username)
    db.commit()
    return res


@router.get("/conflicts")
def list_conflicts(status: str = "", user=Depends(require_roles("admin", "coordinator")), db: Session = Depends(get_db)):
    q = db.query(models.Conflict)
    if status:
        q = q.filter(models.Conflict.status == status)
    out = []
    reds = {r.event_id: r for r in db.query(models.Redemption).all()}
    toks = {t.token_id: t for t in db.query(models.Token).all()}
    for c in q.order_by(models.Conflict.id.desc()).all():
        t = toks.get(c.token_id)
        if user.role == "coordinator" and (not t or t.camp_code != user.camp_code):
            continue
        evs = [reds[e] for e in json.loads(c.event_ids) if e in reds]
        out.append({"conflict_code": c.conflict_code, "type": c.type, "token_id": c.token_id,
                    "household_id": t.household_id if t else None, "camp_code": t.camp_code if t else None,
                    "detail": c.detail, "status": c.status, "resolution": c.resolution, "resolved_by": c.resolved_by,
                    "created_at": c.created_at.isoformat(), "device_ids": json.loads(c.device_ids),
                    "events": [{"event_id": e.event_id, "device_id": e.device_id, "volunteer_code": e.volunteer_code,
                                "camp_code": e.camp_code, "event_ts": e.event_ts, "status": e.sync_status} for e in evs]})
    return out


@router.post("/conflicts/{code}/resolve")
def resolve(code: str, body: schemas.ResolveIn, user=Depends(require_roles("admin")), db: Session = Depends(get_db)):
    c = db.query(models.Conflict).filter_by(conflict_code=code).first()
    if not c:
        raise HTTPException(404, "Conflict not found")
    if c.status == "resolved":
        raise HTTPException(409, "Already resolved")
    c.status, c.resolution, c.resolved_by, c.resolved_at = "resolved", body.resolution, user.username, datetime.now(timezone.utc)
    append_audit(db, "CONFLICT_RESOLVED", user.username, {"conflict": code, "resolution": body.resolution})
    db.commit()   # the original events stay untouched; only the conflict status changes
    return {"conflict_code": code, "status": "resolved"}
