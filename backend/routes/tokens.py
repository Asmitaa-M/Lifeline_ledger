import io, json
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy.orm import Session
import qrcode
from database import get_db
import models, schemas
from security import (require_roles, canonical, sign_with_delegate, verify_sig, root_public, utc_iso)
from services.audit_log import append_audit

router = APIRouter(prefix="/api/tokens", tags=["tokens"])
STAFF = ("admin", "coordinator", "volunteer")


def parse_iso(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def envelope_of(t: models.Token) -> dict:
    """The exact object encoded in the QR code. Payload bytes = canonical(payload)."""
    return {"v": 1, "p": json.loads(t.payload_json), "s": t.signature, "k": t.key_id}


def tok_dict(t: models.Token, with_envelope=True):
    d = {"token_id": t.token_id, "household_id": t.household_id, "package": t.package_code, "quantity": t.quantity,
         "camp_code": t.camp_code, "key_id": t.key_id, "issued_at": utc_iso(t.issued_at), "valid_until": utc_iso(t.valid_until),
         "status": t.status, "issued_by": t.issued_by}
    if with_envelope:
        d["envelope"] = envelope_of(t)
    return d


def verify_envelope(db: Session, env: dict, check_state: bool = True) -> dict:
    """Server-side mirror of the browser's offline verification."""
    checks, now = [], datetime.now(timezone.utc)

    def fail(code, msg):
        return {"valid": False, "code": code, "message": msg, "checks": checks}

    try:
        payload, sig, key_id = env["p"], env["s"], env["k"]
        payload_bytes = canonical(payload)
    except (KeyError, TypeError, ValueError):
        return fail("MALFORMED", "QR content is not a valid voucher envelope")
    auth = db.query(models.Authority).filter_by(key_id=key_id).first()
    if not auth or auth.is_root:
        return fail("UNKNOWN_KEY", f"Unknown signing key {key_id}")
    if not verify_sig(root_public(), auth.cert_payload.encode(), auth.cert_signature):
        return fail("BAD_CERT", "Delegate certificate not signed by root")
    checks.append("delegate certificate valid (root-signed)")
    if db.query(models.Revocation).filter_by(kind="KEY", ref_id=key_id).first():
        return fail("KEY_REVOKED", "Issuing key has been revoked")
    if not verify_sig(auth.public_key, payload_bytes, sig):
        return fail("BAD_SIGNATURE", "Signature does not match payload (QR was modified or forged)")
    checks.append("Ed25519 signature valid")
    try:
        if parse_iso(payload["valid_until"]) < now:
            return fail("EXPIRED", "Voucher has expired")
    except (KeyError, ValueError):
        return fail("MALFORMED", "Bad expiry")
    checks.append("not expired")
    if check_state:
        t = db.query(models.Token).filter_by(token_id=payload.get("token_id")).first()
        if not t:
            return fail("UNKNOWN_TOKEN", "Token not found on server")
        if t.status == "revoked":
            return fail("TOKEN_REVOKED", "Voucher has been revoked")
        if t.status == "redeemed":
            return {"valid": True, "code": "ALREADY_REDEEMED", "message": "Signature valid but already redeemed on the server",
                    "checks": checks, "payload": payload}
    return {"valid": True, "code": "OK", "message": "Voucher is authentic", "checks": checks, "payload": payload}


@router.post("/issue", status_code=201)
def issue(body: schemas.TokenIssueIn, user=Depends(require_roles(*STAFF)), db: Session = Depends(get_db)):
    h = db.query(models.Household).filter_by(household_id=body.household_id).first()
    if not h:
        raise HTTPException(404, "Household not found")
    if user.role != "admin" and user.camp_code != h.camp_code:
        raise HTTPException(403, "You can only issue vouchers for your own camp")
    if not db.query(models.Package).filter_by(code=body.package_code).first():
        raise HTTPException(422, "Unknown package")
    if db.query(models.Token).filter(models.Token.household_pk == h.id, models.Token.package_code == body.package_code,
                                     models.Token.status != "revoked").first():
        raise HTTPException(409, "This household already has an active voucher for this package")
    auth = db.query(models.Authority).filter_by(is_root=False, status="active").order_by(models.Authority.id.desc()).first()
    if not auth:
        raise HTTPException(503, "No active issuing key. An admin must rotate keys (Keys & devices -> Rotate key) before vouchers can be issued.")
    last = db.query(models.Token).order_by(models.Token.id.desc()).first()
    token_id = f"LL-{1001 + (last.id if last else 0)}"
    now = datetime.now(timezone.utc)
    valid_until = now + timedelta(days=body.valid_days)
    payload = {"token_id": token_id, "household_id": h.household_id, "package": body.package_code, "quantity": body.quantity,
               "assigned_camp": h.camp_code, "issued_at": utc_iso(now), "valid_until": utc_iso(valid_until),
               "issuer": auth.key_id, "version": 1}
    pb = canonical(payload)                      # sign the exact canonical bytes
    sig = sign_with_delegate(auth.key_id, pb)
    t = models.Token(token_id=token_id, household_pk=h.id, household_id=h.household_id, package_code=body.package_code,
                     quantity=body.quantity, camp_code=h.camp_code, key_id=auth.key_id, issued_by=user.username,
                     issued_at=now, valid_until=valid_until, version=1, payload_json=pb.decode(), signature=sig)
    db.add(t)
    append_audit(db, "TOKEN_ISSUED", user.username, {"token": token_id, "household": h.household_id, "key": auth.key_id})
    db.commit()
    return tok_dict(t)


@router.get("")
def list_tokens(household_id: str = "", camp: str = "", status: str = "", user=Depends(require_roles(*STAFF)),
                db: Session = Depends(get_db)):
    q = db.query(models.Token)
    if user.role != "admin":
        q = q.filter(models.Token.camp_code == user.camp_code)
    elif camp:
        q = q.filter(models.Token.camp_code == camp)
    if household_id:
        q = q.filter(models.Token.household_id == household_id)
    if status:
        q = q.filter(models.Token.status == status)
    return [tok_dict(t) for t in q.order_by(models.Token.id.desc()).limit(300).all()]


@router.post("/verify")
def verify(body: schemas.VerifyIn, user=Depends(require_roles(*STAFF)), db: Session = Depends(get_db)):
    return verify_envelope(db, body.envelope)


def _get_token(db, token_id, user):
    t = db.query(models.Token).filter_by(token_id=token_id).first()
    if not t:
        raise HTTPException(404, "Token not found")
    if user.role != "admin" and user.camp_code != t.camp_code:
        raise HTTPException(403, "Not your camp")
    return t


@router.get("/{token_id}")
def get_token(token_id: str, user=Depends(require_roles(*STAFF)), db: Session = Depends(get_db)):
    return tok_dict(_get_token(db, token_id, user))


@router.get("/{token_id}/qr.png")
def qr_png(token_id: str, user=Depends(require_roles(*STAFF)), db: Session = Depends(get_db)):
    t = _get_token(db, token_id, user)
    img = qrcode.make(json.dumps(envelope_of(t), separators=(",", ":")), box_size=8, border=3,
                      error_correction=qrcode.constants.ERROR_CORRECT_M)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return Response(buf.getvalue(), media_type="image/png",
                    headers={"Content-Disposition": f'attachment; filename="{token_id}.png"'})


@router.post("/{token_id}/revoke")
def revoke(token_id: str, body: schemas.RevokeIn, user=Depends(require_roles("admin")), db: Session = Depends(get_db)):
    t = _get_token(db, token_id, user)
    if t.status == "revoked":
        raise HTTPException(409, "Already revoked")
    t.status = "revoked"
    db.add(models.Revocation(kind="TOKEN", ref_id=token_id, reason=body.reason, revoked_by=user.username))
    append_audit(db, "TOKEN_REVOKED", user.username, {"token": token_id, "reason": body.reason})
    db.commit()
    return tok_dict(t)
