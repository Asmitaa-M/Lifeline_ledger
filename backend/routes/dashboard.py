from collections import Counter, defaultdict
from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session
from database import get_db
import models
from security import require_roles
from services.allocation import recommend
from services.audit_log import verify_audit_chain
from routes.stock import reconcile_rows

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])


def _kpis(db, camp=None):
    hq = db.query(func.count(models.Household.id))
    sq = db.query(func.coalesce(func.sum(models.Stock.allocated), 0), func.coalesce(func.sum(models.Stock.distributed), 0))
    cq = db.query(models.Conflict).filter(models.Conflict.status == "open")
    if camp:
        hq, sq = hq.filter(models.Household.camp_code == camp), sq.filter(models.Stock.camp_code == camp)
        cq = cq.join(models.Token, models.Token.token_id == models.Conflict.token_id).filter(models.Token.camp_code == camp)
    alloc, dist = sq.one()
    pend = db.query(func.coalesce(func.sum(models.DeviceKey.pending_events), 0))
    if camp:
        pend = pend.join(models.Volunteer, models.Volunteer.volunteer_code == models.DeviceKey.volunteer_code).filter(models.Volunteer.camp_code == camp)
    return {"households": hq.scalar(), "kits_distributed": int(dist), "remaining_stock": int(alloc - dist),
            "pending_sync_events": int(pend.scalar()), "open_conflicts": cq.count(),
            "active_camps": db.query(models.Camp).filter_by(active=True).count() if not camp else 1}


@router.get("/summary")
def summary(user=Depends(require_roles("admin", "coordinator")), db: Session = Depends(get_db)):
    camp = user.camp_code if user.role == "coordinator" else None
    reds = db.query(models.Redemption).filter(models.Redemption.sync_status != "rejected")
    if camp:
        reds = reds.filter(models.Redemption.camp_code == camp)
    reds = reds.all()
    toks = {t.token_id: t for t in db.query(models.Token).all()}
    hh = {h.household_id: h for h in db.query(models.Household).all()}

    daily = Counter(r.event_ts[:10] for r in reds)
    area_kits, area_hh = Counter(), Counter()
    for h in hh.values():
        if not camp or h.camp_code == camp:
            area_hh[h.area] += 1
    for r in reds:
        t = toks.get(r.token_id)
        if t and t.household_id in hh:
            area_kits[hh[t.household_id].area] += r.quantity
    vol = Counter(r.volunteer_code for r in reds)
    conf = Counter()
    for c in db.query(models.Conflict).all():
        conf[(c.type, c.status)] += 1
    allocation = recommend(db)["recommendations"]
    if camp:
        allocation = [a for a in allocation if a["camp_code"] == camp]
    camps = db.query(models.Camp).filter_by(active=True)
    if camp:
        camps = camps.filter_by(code=camp)
    prio = {a["camp_code"]: a for a in allocation}
    return {
        "simulated_data_notice": "Demo data is fictional and simulated.",
        "kpis": _kpis(db, camp),
        "daily_distribution": [{"date": d, "kits": n} for d, n in sorted(daily.items())],
        "camp_stock": [r for r in reconcile_rows(db, user)],
        "allocation_by_area": [{"area": a, "households": area_hh[a], "kits": area_kits.get(a, 0)} for a in sorted(area_hh)],
        "volunteer_activity": [{"volunteer": v, "redemptions": n} for v, n in vol.most_common()],
        "conflicts": [{"type": t, "status": s, "count": n} for (t, s), n in conf.items()],
        "map": [{"code": c.code, "name": c.name, "area": c.area, "lat": c.latitude, "lng": c.longitude,
                 "affected_people": c.affected_people, "priority": prio.get(c.code, {}).get("priority", "LOW"),
                 "score": prio.get(c.code, {}).get("priority_score", 0)} for c in camps.all()],
    }


@router.get("/volunteer")
def volunteer_summary(user=Depends(require_roles("volunteer", "coordinator", "admin")), db: Session = Depends(get_db)):
    vol = db.query(models.Volunteer).filter_by(user_id=user.id).first()
    code = vol.volunteer_code if vol else None
    return {"volunteer_code": code, "camp_code": user.camp_code,
            "households_registered": db.query(models.Household).filter_by(registered_by=code).count() if code else 0,
            "tokens_issued": db.query(models.Token).filter_by(issued_by=user.username).count(),
            "redemptions_synced": db.query(models.Redemption).filter_by(volunteer_code=code).filter(models.Redemption.sync_status != "rejected").count() if code else 0,
            "camp_households": db.query(models.Household).filter_by(camp_code=user.camp_code).count() if user.camp_code else 0}


@router.get("/auditor")
def auditor(user=Depends(require_roles("auditor", "admin")), db: Session = Depends(get_db)):
    """Aggregate-only. No names, contacts, household IDs or event-level data."""
    rows = reconcile_rows(db)
    return {"totals": {"households": db.query(models.Household).count(), "kits_distributed": sum(r["distributed"] for r in rows),
                       "kits_allocated": sum(r["allocated"] for r in rows),
                       "open_conflicts": db.query(models.Conflict).filter_by(status="open").count(),
                       "resolved_conflicts": db.query(models.Conflict).filter_by(status="resolved").count(),
                       "handover_confirmations": db.query(models.HandoverConfirmation).count()},
            "by_camp": [{"camp_code": r["camp_code"], "allocated": r["allocated"], "distributed": r["distributed"],
                         "remaining": r["remaining"], "flags": r["flags"]} for r in rows],
            "integrity": verify_audit_chain(db),
            "merkle_batches": db.query(models.MerkleRoot).count()}
