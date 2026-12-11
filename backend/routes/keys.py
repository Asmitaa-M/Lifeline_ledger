"""Issuing-key management (root + delegates, rotation, revocation) and device registration."""
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from database import get_db
import models, schemas
from security import require_roles, current_user, root_public, fingerprint, create_delegate
from services.audit_log import append_audit

router = APIRouter(prefix="/api", tags=["keys"])


def keys_payload(db: Session) -> dict:
    """Everything a verifier needs offline. Contains PUBLIC data only."""
    revoked = {r.ref_id for r in db.query(models.Revocation).filter_by(kind="KEY").all()}
    delegates = []
    for a in db.query(models.Authority).filter_by(is_root=False).order_by(models.Authority.id).all():
        delegates.append({"key_id": a.key_id, "name": a.name, "public_key": a.public_key, "cert_payload": a.cert_payload,
                          "cert_signature": a.cert_signature, "status": "revoked" if a.key_id in revoked else a.status})
    return {"root": {"public_key": root_public(), "fingerprint": fingerprint(root_public())},
            "delegates": delegates, "revoked_keys": sorted(revoked)}


@router.get("/keys")
def get_keys(user=Depends(current_user), db: Session = Depends(get_db)):
    return keys_payload(db)


@router.post("/keys/rotate", status_code=201)
def rotate(user=Depends(require_roles("admin")), db: Session = Depends(get_db)):
    """New delegate becomes the issuer. Old keys stay valid for verifying vouchers already issued."""
    for a in db.query(models.Authority).filter_by(is_root=False, status="active").all():
        a.status = "rotated"
    n = db.query(models.Authority).filter_by(is_root=False).count() + 1
    key_id = f"KEY-{datetime.now(timezone.utc).year}-{n:02d}"
    create_delegate(db, key_id, f"Delegate issuing key {n}")
    append_audit(db, "KEY_ROTATED", user.username, {"new_key": key_id})
    db.commit()
    return keys_payload(db)


@router.post("/keys/{key_id}/revoke")
def revoke_key(key_id: str, body: schemas.RevokeIn, user=Depends(require_roles("admin")), db: Session = Depends(get_db)):
    a = db.query(models.Authority).filter_by(key_id=key_id, is_root=False).first()
    if not a:
        raise HTTPException(404, "Delegate key not found")
    if db.query(models.Revocation).filter_by(kind="KEY", ref_id=key_id).first():
        raise HTTPException(409, "Already revoked")
    a.status = "revoked"
    db.add(models.Revocation(kind="KEY", ref_id=key_id, reason=body.reason, revoked_by=user.username))
    append_audit(db, "KEY_REVOKED", user.username, {"key": key_id, "reason": body.reason})
    db.commit()
    return keys_payload(db)


# ---------- devices ----------
@router.post("/devices/register", status_code=201)
def register_device(body: schemas.DeviceIn, user=Depends(require_roles("volunteer", "coordinator", "admin")),
                    db: Session = Depends(get_db)):
    vol = db.query(models.Volunteer).filter_by(user_id=user.id).first()
    if not vol:
        raise HTTPException(403, "Only registered volunteers can register a signing device")
    d = db.query(models.DeviceKey).filter_by(device_id=body.device_id).first()
    if d:
        if d.public_key != body.public_key or d.volunteer_code != vol.volunteer_code:
            raise HTTPException(409, "Device ID already registered with a different key/owner")
        return {"device_id": d.device_id, "status": d.status, "chain_counter": d.chain_counter, "chain_head": d.chain_head}
    d = models.DeviceKey(device_id=body.device_id, public_key=body.public_key, volunteer_code=vol.volunteer_code)
    db.add(d)
    append_audit(db, "DEVICE_REGISTERED", user.username, {"device": body.device_id})
    db.commit()
    return {"device_id": d.device_id, "status": d.status, "chain_counter": 0, "chain_head": d.chain_head}


@router.get("/devices")
def list_devices(user=Depends(require_roles("admin", "coordinator")), db: Session = Depends(get_db)):
    q = db.query(models.DeviceKey, models.Volunteer).join(models.Volunteer, models.Volunteer.volunteer_code == models.DeviceKey.volunteer_code)
    if user.role == "coordinator":
        q = q.filter(models.Volunteer.camp_code == user.camp_code)
    return [{"device_id": d.device_id, "volunteer_code": d.volunteer_code, "camp_code": v.camp_code, "status": d.status,
             "chain_counter": d.chain_counter, "pending_events": d.pending_events,
             "last_seen": d.last_seen.isoformat() if d.last_seen else None} for d, v in q.all()]


@router.post("/devices/{device_id}/revoke")
def revoke_device(device_id: str, body: schemas.RevokeIn, user=Depends(require_roles("admin")), db: Session = Depends(get_db)):
    d = db.query(models.DeviceKey).filter_by(device_id=device_id).first()
    if not d:
        raise HTTPException(404, "Device not found")
    d.status = "revoked"
    if not db.query(models.Revocation).filter_by(kind="DEVICE", ref_id=device_id).first():
        db.add(models.Revocation(kind="DEVICE", ref_id=device_id, reason=body.reason, revoked_by=user.username))
    append_audit(db, "DEVICE_REVOKED", user.username, {"device": device_id})
    db.commit()
    return {"device_id": device_id, "status": "revoked"}
