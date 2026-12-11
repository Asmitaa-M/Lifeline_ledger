import re
from difflib import SequenceMatcher
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from database import get_db
import models, schemas
from security import require_roles, contact_hash
from services.audit_log import append_audit

router = APIRouter(prefix="/api/households", tags=["households"])
STAFF = ("admin", "coordinator", "volunteer")


def norm(s: str) -> str:
    return re.sub(r"[^a-z0-9 ]", "", s.lower()).strip()


def hh_dict(h):
    return {"household_id": h.household_id, "ref_name": h.ref_name, "size": h.size, "area": h.area, "camp_code": h.camp_code,
            "contact_hint": h.contact_hint, "special_needs": h.special_needs, "needs_review": h.needs_review,
            "registered_by": h.registered_by, "registered_at": h.registered_at.isoformat() if h.registered_at else None}


def find_duplicates(db, body: schemas.HouseholdIn):
    """Fuzzy match -> candidates for HUMAN review. Never auto-rejects."""
    ch = contact_hash(body.contact) if body.contact else None
    out = []
    for h in db.query(models.Household).filter(models.Household.area.ilike(body.area)).all():
        ratio = SequenceMatcher(None, norm(body.ref_name), norm(h.ref_name)).ratio()
        reasons = []
        if ch and h.contact_hash == ch:
            reasons.append("same contact number")
        if ratio >= 0.82 and abs(h.size - body.size) <= 1:
            reasons.append(f"very similar name ({round(ratio * 100)}%) and household size")
        if reasons:
            out.append({**hh_dict(h), "similarity": round(ratio, 2), "reasons": reasons})
    return sorted(out, key=lambda x: -x["similarity"])


def check_camp_scope(user, camp_code):
    if user.role != "admin" and user.camp_code != camp_code:
        raise HTTPException(403, "You can only work in your assigned camp")


@router.post("/check-duplicates")
def check_duplicates(body: schemas.HouseholdIn, user=Depends(require_roles(*STAFF)), db: Session = Depends(get_db)):
    return {"candidates": find_duplicates(db, body)}


@router.post("", status_code=201)
def register(body: schemas.HouseholdIn, user=Depends(require_roles(*STAFF)), db: Session = Depends(get_db)):
    check_camp_scope(user, body.camp_code)
    if not db.query(models.Camp).filter_by(code=body.camp_code, active=True).first():
        raise HTTPException(422, "Unknown or inactive camp")
    cands = find_duplicates(db, body)
    if cands and not body.force:
        raise HTTPException(409, detail={"message": "Possible duplicate household. Review and confirm.", "candidates": cands})
    vol = db.query(models.Volunteer).filter_by(user_id=user.id).first()
    last = db.query(models.Household).order_by(models.Household.id.desc()).first()
    h = models.Household(household_id=f"HH-{(last.id if last else 0) + 1:04d}", ref_name=body.ref_name, size=body.size,
                         area=body.area, camp_code=body.camp_code, special_needs=body.special_needs,
                         contact_hash=contact_hash(body.contact) if body.contact else None,
                         contact_hint=body.contact[-2:] if body.contact else None,
                         needs_review=bool(cands), registered_by=vol.volunteer_code if vol else user.username)
    db.add(h)
    append_audit(db, "HOUSEHOLD_REGISTERED", user.username, {"household": h.household_id, "camp": h.camp_code, "flagged_duplicate": bool(cands)})
    db.commit()
    return hh_dict(h)


@router.get("")
def list_households(q: str = Query("", max_length=60), camp: str = "", area: str = "", needs_review: bool = False,
                    limit: int = Query(200, le=500), user=Depends(require_roles(*STAFF)), db: Session = Depends(get_db)):
    query = db.query(models.Household)
    if user.role != "admin":
        query = query.filter(models.Household.camp_code == user.camp_code)
    elif camp:
        query = query.filter(models.Household.camp_code == camp)
    if q:
        like = f"%{q}%"
        query = query.filter((models.Household.ref_name.ilike(like)) | (models.Household.household_id.ilike(like)))
    if area:
        query = query.filter(models.Household.area.ilike(area))
    if needs_review:
        query = query.filter(models.Household.needs_review.is_(True))
    rows = query.order_by(models.Household.id.desc()).limit(limit).all()
    issued = {t.household_pk: t.token_id for t in db.query(models.Token).filter(models.Token.status != "revoked").all()}
    return [{**hh_dict(h), "token_id": issued.get(h.id)} for h in rows]


@router.get("/{household_id}")
def get_household(household_id: str, user=Depends(require_roles(*STAFF)), db: Session = Depends(get_db)):
    h = db.query(models.Household).filter_by(household_id=household_id).first()
    if not h:
        raise HTTPException(404, "Household not found")
    check_camp_scope(user, h.camp_code)
    return hh_dict(h)


@router.post("/{household_id}/clear-review")
def clear_review(household_id: str, user=Depends(require_roles("admin", "coordinator")), db: Session = Depends(get_db)):
    h = db.query(models.Household).filter_by(household_id=household_id).first()
    if not h:
        raise HTTPException(404, "Household not found")
    check_camp_scope(user, h.camp_code)
    h.needs_review = False
    append_audit(db, "DUPLICATE_REVIEW_CLEARED", user.username, {"household": household_id})
    db.commit()
    return hh_dict(h)
