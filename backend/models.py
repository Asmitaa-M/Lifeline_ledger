"""SQLAlchemy models. Personal data is deliberately minimal (see README: privacy & retention)."""
from datetime import datetime, timezone
from sqlalchemy import (Column, Integer, String, Boolean, DateTime, ForeignKey, Text,
                        UniqueConstraint, Index, Float)
from database import Base


def utcnow():
    return datetime.now(timezone.utc)


class Camp(Base):
    __tablename__ = "camps"
    id = Column(Integer, primary_key=True)
    code = Column(String(20), unique=True, nullable=False)
    name = Column(String(120), nullable=False)
    area = Column(String(80), nullable=False)
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    distance_km = Column(Float, default=5.0)          # distance from main depot
    affected_people = Column(Integer, default=0)      # estimate entered by authority (fictional in demo)
    active = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)


class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True)
    username = Column(String(50), unique=True, nullable=False)
    password_hash = Column(String(300), nullable=False)
    full_name = Column(String(100), nullable=False)
    role = Column(String(20), nullable=False)          # admin|coordinator|volunteer|auditor
    camp_code = Column(String(20), ForeignKey("camps.code"), nullable=True)
    active = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)


class Volunteer(Base):
    __tablename__ = "volunteers"
    id = Column(Integer, primary_key=True)
    volunteer_code = Column(String(20), unique=True, nullable=False)
    user_id = Column(Integer, ForeignKey("users.id"), unique=True, nullable=False)
    camp_code = Column(String(20), ForeignKey("camps.code"), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow)


class Authority(Base):
    """Issuing keys. Root key signs delegate certificates; delegates sign vouchers."""
    __tablename__ = "authorities"
    id = Column(Integer, primary_key=True)
    key_id = Column(String(40), unique=True, nullable=False)
    name = Column(String(120), nullable=False)
    public_key = Column(String(64), nullable=False)   # hex Ed25519 public key
    is_root = Column(Boolean, default=False)
    cert_payload = Column(Text, nullable=True)        # canonical JSON signed by root (delegates only)
    cert_signature = Column(String(128), nullable=True)
    status = Column(String(12), default="active")     # active|rotated|revoked
    valid_until = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)


class Package(Base):
    __tablename__ = "packages"
    id = Column(Integer, primary_key=True)
    code = Column(String(40), unique=True, nullable=False)
    name = Column(String(120), nullable=False)
    description = Column(String(300))


class Household(Base):
    __tablename__ = "households"
    id = Column(Integer, primary_key=True)
    household_id = Column(String(20), unique=True, nullable=False)
    ref_name = Column(String(100), nullable=False)    # a reference/alias, not a legal identity
    size = Column(Integer, nullable=False)
    area = Column(String(80), nullable=False)
    camp_code = Column(String(20), ForeignKey("camps.code"), nullable=False)
    contact_hash = Column(String(64), nullable=True)  # HMAC of phone, for dedupe only (NOT anonymous)
    contact_hint = Column(String(6), nullable=True)   # last 2 digits shown to volunteers
    special_needs = Column(String(30), default="NONE")
    needs_review = Column(Boolean, default=False)     # flagged as possible duplicate
    registered_by = Column(String(20), nullable=False)
    registered_at = Column(DateTime(timezone=True), default=utcnow)
    __table_args__ = (Index("ix_hh_camp", "camp_code"), Index("ix_hh_area", "area"))


class Token(Base):
    __tablename__ = "tokens"
    id = Column(Integer, primary_key=True)
    token_id = Column(String(20), unique=True, nullable=False)
    household_pk = Column(Integer, ForeignKey("households.id"), nullable=False)
    household_id = Column(String(20), nullable=False)
    package_code = Column(String(40), ForeignKey("packages.code"), nullable=False)
    quantity = Column(Integer, nullable=False, default=1)
    camp_code = Column(String(20), ForeignKey("camps.code"), nullable=False)
    key_id = Column(String(40), ForeignKey("authorities.key_id"), nullable=False)
    issued_by = Column(String(50), nullable=False)
    issued_at = Column(DateTime(timezone=True), default=utcnow)
    valid_until = Column(DateTime(timezone=True), nullable=False)
    version = Column(Integer, default=1)
    payload_json = Column(Text, nullable=False)       # exact canonical payload that was signed
    signature = Column(String(128), nullable=False)
    status = Column(String(12), default="issued")     # issued|redeemed|revoked
    __table_args__ = (Index("ix_tok_camp", "camp_code"), Index("ix_tok_hh", "household_pk"))


class DeviceKey(Base):
    __tablename__ = "device_keys"
    id = Column(Integer, primary_key=True)
    device_id = Column(String(40), unique=True, nullable=False)
    public_key = Column(String(64), nullable=False)
    volunteer_code = Column(String(20), ForeignKey("volunteers.volunteer_code"), nullable=False)
    status = Column(String(10), default="active")     # active|revoked
    chain_counter = Column(Integer, default=0)        # last accepted counter
    chain_head = Column(String(64), default="0" * 64)
    registered_at = Column(DateTime(timezone=True), default=utcnow)
    pending_events = Column(Integer, default=0)       # reported by the device at each sync/heartbeat
    last_seen = Column(DateTime(timezone=True), nullable=True)


class Redemption(Base):
    __tablename__ = "redemptions"
    id = Column(Integer, primary_key=True)
    event_id = Column(String(40), unique=True, nullable=False)   # idempotency key
    token_id = Column(String(20), ForeignKey("tokens.token_id"), nullable=True)
    token_ref = Column(String(40), nullable=False)               # as claimed by the device
    device_id = Column(String(40), ForeignKey("device_keys.device_id"), nullable=False)
    volunteer_code = Column(String(20), nullable=False)
    camp_code = Column(String(20), nullable=False)
    package_code = Column(String(40))
    quantity = Column(Integer, default=1)
    event_ts = Column(String(40), nullable=False)                # device clock (UNTRUSTED)
    counter = Column(Integer, nullable=False)
    prev_hash = Column(String(64), nullable=False)
    event_hash = Column(String(64), unique=True, nullable=False)
    signature = Column(String(128), nullable=False)
    verification = Column(String(20), default="OFFLINE_CACHED")
    received_at = Column(DateTime(timezone=True), default=utcnow)
    sync_status = Column(String(12), nullable=False)             # accepted|conflict|rejected
    reject_reason = Column(String(200))
    merkle_batch = Column(Integer, nullable=True)
    __table_args__ = (Index("ix_red_token", "token_id"), Index("ix_red_dev", "device_id", "counter"),
                      Index("ix_red_camp", "camp_code"))


class Stock(Base):
    __tablename__ = "stock"
    id = Column(Integer, primary_key=True)
    camp_code = Column(String(20), ForeignKey("camps.code"), nullable=False)
    package_code = Column(String(40), ForeignKey("packages.code"), nullable=False)
    allocated = Column(Integer, default=0)
    distributed = Column(Integer, default=0)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
    __table_args__ = (UniqueConstraint("camp_code", "package_code", name="uq_stock"),)


class Conflict(Base):
    __tablename__ = "conflicts"
    id = Column(Integer, primary_key=True)
    conflict_code = Column(String(20), unique=True, nullable=False)
    type = Column(String(30), nullable=False)    # DOUBLE_REDEMPTION|WRONG_CAMP|REVOKED_TOKEN|EXPIRED|CHAIN_FORK
    token_id = Column(String(20), nullable=True)
    event_ids = Column(Text, nullable=False)     # JSON list; original events are never deleted
    device_ids = Column(Text, nullable=False)
    detail = Column(String(300))
    status = Column(String(12), default="open")  # open|resolved
    resolution = Column(String(300))
    resolved_by = Column(String(50))
    created_at = Column(DateTime(timezone=True), default=utcnow)
    resolved_at = Column(DateTime(timezone=True))


class AuditEvent(Base):
    """Server-side hash-chained audit log."""
    __tablename__ = "audit_events"
    id = Column(Integer, primary_key=True)
    event_type = Column(String(40), nullable=False)
    actor = Column(String(50), nullable=False)
    details = Column(Text, nullable=False)
    prev_hash = Column(String(64), nullable=False)
    hash = Column(String(64), unique=True, nullable=False)
    created_at = Column(String(40), nullable=False)


class MerkleRoot(Base):
    __tablename__ = "merkle_roots"
    id = Column(Integer, primary_key=True)
    batch_no = Column(Integer, unique=True, nullable=False)
    root = Column(String(64), nullable=False)
    leaf_count = Column(Integer, nullable=False)
    committed_by = Column(String(50), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow)


class HandoverConfirmation(Base):
    __tablename__ = "handover_confirmations"
    id = Column(Integer, primary_key=True)
    event_id = Column(String(40), ForeignKey("redemptions.event_id"), unique=True, nullable=False)
    method = Column(String(20), nullable=False)      # PIN|WITNESS|VOLUNTEER_ATTESTED
    pin_hash = Column(String(64))
    witness_name = Column(String(80))
    confirmed_at = Column(String(40), nullable=False)
    received_at = Column(DateTime(timezone=True), default=utcnow)


class Revocation(Base):
    __tablename__ = "revocations"
    id = Column(Integer, primary_key=True)
    kind = Column(String(10), nullable=False)        # KEY|TOKEN|DEVICE
    ref_id = Column(String(40), nullable=False)
    reason = Column(String(200))
    revoked_by = Column(String(50), nullable=False)
    revoked_at = Column(DateTime(timezone=True), default=utcnow)
    __table_args__ = (UniqueConstraint("kind", "ref_id", name="uq_revocation"),)
