import os
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session
from database import get_db
import models, schemas
from security import check_password, make_token, current_user, throttle_check, throttle_fail, throttle_ok

router = APIRouter(prefix="/api/auth", tags=["auth"])
DEMO_MODE = os.getenv("LL_DEMO_MODE", "1") == "1"


def user_dict(u: models.User, db: Session) -> dict:
    vol = db.query(models.Volunteer).filter_by(user_id=u.id).first()
    return {"username": u.username, "full_name": u.full_name, "role": u.role, "camp_code": u.camp_code,
            "volunteer_code": vol.volunteer_code if vol else None}


@router.post("/login")
def login(body: schemas.LoginIn, request: Request, db: Session = Depends(get_db)):
    key = f"{body.username}|{request.client.host if request.client else '?'}"
    throttle_check(key)
    u = db.query(models.User).filter_by(username=body.username, active=True).first()
    if not u or not check_password(body.password, u.password_hash):
        throttle_fail(key)
        raise HTTPException(401, "Wrong username or password")
    throttle_ok(key)
    return {"access_token": make_token(u), "token_type": "bearer", "user": user_dict(u, db)}


@router.get("/me")
def me(user: models.User = Depends(current_user), db: Session = Depends(get_db)):
    return user_dict(user, db)


@router.get("/demo-accounts")
def demo_accounts(db: Session = Depends(get_db)):
    """Fictional demo logins shown on the login page. Disable with LL_DEMO_MODE=0."""
    if not DEMO_MODE:
        return []
    return [{"username": u.username, "role": u.role, "full_name": u.full_name, "camp_code": u.camp_code,
             "password": "Demo@1234"} for u in db.query(models.User).order_by(models.User.id).all()]
