from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session
from database import get_db
import models, schemas
from security import current_user, require_roles
from services.audit_log import append_audit

router = APIRouter(prefix="/api/camps", tags=["camps"])


def camp_dict(c, db):
    hh = db.query(func.count(models.Household.id), func.coalesce(func.sum(models.Household.size), 0)).filter_by(camp_code=c.code).one()
    st = db.query(func.coalesce(func.sum(models.Stock.allocated), 0), func.coalesce(func.sum(models.Stock.distributed), 0)).filter_by(camp_code=c.code).one()
    vols = db.query(func.count(models.Volunteer.id)).filter_by(camp_code=c.code).scalar()
    return {"code": c.code, "name": c.name, "area": c.area, "latitude": c.latitude, "longitude": c.longitude,
            "distance_km": c.distance_km, "affected_people": c.affected_people, "active": c.active,
            "households": hh[0], "registered_people": int(hh[1]), "volunteers": vols,
            "allocated": int(st[0]), "distributed": int(st[1])}


@router.get("")
def list_camps(user=Depends(current_user), db: Session = Depends(get_db)):
    q = db.query(models.Camp).order_by(models.Camp.code)
    if user.role in ("volunteer", "coordinator"):
        q = q.filter(models.Camp.code == user.camp_code)   # staff see only their camp
    return [camp_dict(c, db) for c in q.all()]


@router.post("", status_code=201)
def create_camp(body: schemas.CampIn, user=Depends(require_roles("admin")), db: Session = Depends(get_db)):
    if db.query(models.Camp).filter_by(code=body.code).first():
        raise HTTPException(409, "Camp code already exists")
    c = models.Camp(**body.model_dump())
    db.add(c)
    append_audit(db, "CAMP_CREATED", user.username, {"camp": body.code})
    db.commit()
    return camp_dict(c, db)


@router.put("/{code}")
def update_camp(code: str, body: schemas.CampIn, user=Depends(require_roles("admin")), db: Session = Depends(get_db)):
    c = db.query(models.Camp).filter_by(code=code).first()
    if not c:
        raise HTTPException(404, "Camp not found")
    if body.code != code:
        raise HTTPException(400, "Camp code cannot be changed")
    for k, v in body.model_dump().items():
        setattr(c, k, v)
    append_audit(db, "CAMP_UPDATED", user.username, {"camp": code})
    db.commit()
    return camp_dict(c, db)
