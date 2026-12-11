"""Server-side hash-chained audit log: every sensitive action appends a linked record."""
import json
from datetime import datetime, timezone
from sqlalchemy.orm import Session
import models
from security import canonical, sha256_hex, HASH_GENESIS


def _entry_hash(prev, etype, actor, details_json, created_at):
    return sha256_hex(canonical({"prev": prev, "type": etype, "actor": actor, "details": details_json, "at": created_at}))


def append_audit(db: Session, event_type: str, actor: str, details: dict) -> models.AuditEvent:
    last = db.query(models.AuditEvent).order_by(models.AuditEvent.id.desc()).first()
    prev = last.hash if last else HASH_GENESIS
    details_json = json.dumps(details, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
    created = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")
    ev = models.AuditEvent(event_type=event_type, actor=actor, details=details_json, prev_hash=prev,
                           hash=_entry_hash(prev, event_type, actor, details_json, created), created_at=created)
    db.add(ev)
    db.flush()
    return ev


def verify_audit_chain(db: Session) -> dict:
    prev, n = HASH_GENESIS, 0
    for ev in db.query(models.AuditEvent).order_by(models.AuditEvent.id).all():
        n += 1
        if ev.prev_hash != prev or ev.hash != _entry_hash(ev.prev_hash, ev.event_type, ev.actor, ev.details, ev.created_at):
            return {"ok": False, "checked": n, "broken_at": ev.id}
        prev = ev.hash
    return {"ok": True, "checked": n, "broken_at": None}
