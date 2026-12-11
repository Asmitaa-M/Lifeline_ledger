from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from database import get_db
import models, schemas
from security import require_roles, utc_iso
from routes.keys import keys_payload
from routes.tokens import envelope_of
from routes.camps import camp_dict
from services.conflict_detector import process_event, process_confirmation

router = APIRouter(prefix="/api/sync", tags=["sync"])
STAFF = ("admin", "coordinator", "volunteer")


@router.get("/bundle")
def bundle(camp: str = "", user=Depends(require_roles(*STAFF)), db: Session = Depends(get_db)):
    """Everything a device caches BEFORE going offline: public keys, revocations, camp info, vouchers, spent list.
    No private keys. No names/contacts of beneficiaries."""
    camp_code = user.camp_code if user.role != "admin" else (camp or None)
    if not camp_code:
        raise HTTPException(400, "Choose a camp (?camp=CODE)")
    c = db.query(models.Camp).filter_by(code=camp_code).first()
    if not c:
        raise HTTPException(404, "Camp not found")
    toks = db.query(models.Token).filter_by(camp_code=camp_code).all()
    revoked_tokens = [r.ref_id for r in db.query(models.Revocation).filter_by(kind="TOKEN").all()]
    return {
        "server_time": utc_iso(datetime.now(timezone.utc)),
        "camp": camp_dict(c, db),
        "keys": keys_payload(db),
        "revoked_tokens": revoked_tokens,
        "vouchers": [{"token_id": t.token_id, "household_id": t.household_id, "package": t.package_code, "quantity": t.quantity,
                      "valid_until": utc_iso(t.valid_until), "status": t.status, "envelope": envelope_of(t)}
                     for t in toks if t.status != "revoked"],
        "spent": [t.token_id for t in toks if t.status == "redeemed"],
    }


def _my_device(db, user, device_id):
    d = db.query(models.DeviceKey).filter_by(device_id=device_id).first()
    if not d:
        raise HTTPException(404, "Device not registered. Register it while online first.")
    vol = db.query(models.Volunteer).filter_by(user_id=user.id).first()
    if user.role != "admin" and (not vol or vol.volunteer_code != d.volunteer_code):
        raise HTTPException(403, "This device belongs to another volunteer")
    return d


@router.post("/upload")
def upload(body: schemas.UploadIn, user=Depends(require_roles(*STAFF)), db: Session = Depends(get_db)):
    device = _my_device(db, user, body.device_id)
    results = [process_event(db, device, ev.model_dump(), user.username)
               for ev in sorted(body.events, key=lambda e: e.counter)]
    conf = [process_confirmation(db, c.model_dump(), user.username) for c in body.confirmations]
    device.pending_events = body.pending_count + sum(1 for r in results if r["status"] == "deferred")
    device.last_seen = datetime.now(timezone.utc)
    db.commit()
    summary = {}
    for r in results:
        summary[r["status"]] = summary.get(r["status"], 0) + 1
    return {"device_id": device.device_id, "chain_counter": device.chain_counter, "chain_head": device.chain_head,
            "summary": summary, "results": results, "confirmations": conf}


@router.post("/heartbeat")
def heartbeat(body: schemas.HeartbeatIn, user=Depends(require_roles(*STAFF)), db: Session = Depends(get_db)):
    d = _my_device(db, user, body.device_id)
    d.pending_events, d.last_seen = body.pending_count, datetime.now(timezone.utc)
    db.commit()
    return {"ok": True, "chain_counter": d.chain_counter, "chain_head": d.chain_head}
