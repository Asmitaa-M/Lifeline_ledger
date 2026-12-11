from collections import Counter
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session
from database import get_db
import models, schemas
from security import require_roles
from services.audit_log import append_audit
from services.allocation import recommend

router = APIRouter(prefix="/api/stock", tags=["stock"])


def _scope(user, q, col):
    return q.filter(col == user.camp_code) if user.role in ("coordinator", "volunteer") else q


def st_dict(s):
    return {"camp_code": s.camp_code, "package_code": s.package_code, "allocated": s.allocated, "distributed": s.distributed,
            "remaining": s.allocated - s.distributed, "updated_at": s.updated_at.isoformat() if s.updated_at else None}


@router.get("")
def list_stock(user=Depends(require_roles("admin", "coordinator", "volunteer", "auditor")), db: Session = Depends(get_db)):
    q = _scope(user, db.query(models.Stock), models.Stock.camp_code)
    return [st_dict(s) for s in q.order_by(models.Stock.camp_code).all()]


@router.put("/allocate")
def allocate(body: schemas.AllocateIn, user=Depends(require_roles("admin")), db: Session = Depends(get_db)):
    """Only the Authority Admin can set allocations (coordinators/volunteers cannot)."""
    if not db.query(models.Camp).filter_by(code=body.camp_code).first():
        raise HTTPException(404, "Camp not found")
    if not db.query(models.Package).filter_by(code=body.package_code).first():
        raise HTTPException(404, "Package not found")
    s = db.query(models.Stock).filter_by(camp_code=body.camp_code, package_code=body.package_code).first()
    old = s.allocated if s else 0
    if not s:
        s = models.Stock(camp_code=body.camp_code, package_code=body.package_code, allocated=0, distributed=0)
        db.add(s)
    s.allocated = body.quantity
    append_audit(db, "STOCK_ALLOCATED", user.username, {"camp": body.camp_code, "package": body.package_code, "from": old, "to": body.quantity})
    db.commit()
    return st_dict(s)


def reconcile_rows(db: Session, user=None):
    rows = []
    q = db.query(models.Stock)
    if user is not None:
        q = _scope(user, q, models.Stock.camp_code)
    for s in q.order_by(models.Stock.camp_code).all():
        reds = db.query(models.Redemption).filter(
            models.Redemption.camp_code == s.camp_code, models.Redemption.package_code == s.package_code,
            models.Redemption.sync_status.in_(["accepted", "conflict"])).all()
        total = sum(r.quantity for r in reds)
        uniq, seen = 0, set()
        for r in reds:
            if r.token_id not in seen:
                seen.add(r.token_id)
                uniq += r.quantity
        flags = []
        if s.allocated < 0 or s.distributed < 0:
            flags.append("NEGATIVE_STOCK")
        if s.distributed > s.allocated:
            flags.append("DISTRIBUTION_EXCEEDS_ALLOCATION")
        if s.distributed != total:
            flags.append("STOCK_REDEMPTION_MISMATCH")
        if total - uniq > 0:
            flags.append("DUPLICATE_REDEMPTION_LEAKAGE")
        rows.append({**st_dict(s), "redemption_total": total, "unique_token_total": uniq, "duplicate_excess": total - uniq,
                     "flags": flags, "ok": not flags})
    return rows


def unusual_patterns(db: Session, per_hour_threshold: int = 25):
    """Flag volunteers who redeem unusually many vouchers within one clock hour (uses device ts, untrusted)."""
    c = Counter()
    for r in db.query(models.Redemption).filter(models.Redemption.sync_status != "rejected").all():
        c[(r.volunteer_code, r.event_ts[:13])] += 1
    return [{"volunteer": v, "hour": h, "events": n} for (v, h), n in c.items() if n > per_hour_threshold]


@router.get("/reconcile")
def reconcile(user=Depends(require_roles("admin", "coordinator", "auditor")), db: Session = Depends(get_db)):
    rows = reconcile_rows(db, user)
    return {"rows": rows, "unusual_patterns": unusual_patterns(db) if user.role != "coordinator" else [],
            "all_ok": all(r["ok"] for r in rows)}


@router.get("/allocation")
def allocation(user=Depends(require_roles("admin", "coordinator")), db: Session = Depends(get_db)):
    data = recommend(db)
    if user.role == "coordinator":
        data["recommendations"] = [r for r in data["recommendations"] if r["camp_code"] == user.camp_code]
    return data


@router.post("/allocation/approve")
def approve(body: schemas.ApproveIn, user=Depends(require_roles("admin")), db: Session = Depends(get_db)):
    """A human approves extra stock suggested by the allocation engine."""
    s = db.query(models.Stock).filter_by(camp_code=body.camp_code, package_code=body.package_code).first()
    if not s:
        if not db.query(models.Camp).filter_by(code=body.camp_code).first():
            raise HTTPException(404, "Camp not found")
        s = models.Stock(camp_code=body.camp_code, package_code=body.package_code, allocated=0, distributed=0)
        db.add(s)
    s.allocated += body.quantity
    append_audit(db, "ALLOCATION_APPROVED", user.username, {"camp": body.camp_code, "added": body.quantity})
    db.commit()
    return st_dict(s)
