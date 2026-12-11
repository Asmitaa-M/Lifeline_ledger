"""Pydantic request models (input validation). Responses are plain dicts to keep things simple."""
import re
from typing import Optional, List
from pydantic import BaseModel, Field, field_validator

ID_RE = r"^[A-Za-z0-9_\-]{1,40}$"
HEX64 = r"^[0-9a-f]{64}$"
SPECIAL_NEEDS = {"NONE", "ELDERLY", "DISABLED", "PREGNANT", "INFANT", "MEDICAL", "SINGLE_PARENT"}


class LoginIn(BaseModel):
    username: str = Field(min_length=1, max_length=50)
    password: str = Field(min_length=1, max_length=100)


class HouseholdIn(BaseModel):
    ref_name: str = Field(min_length=2, max_length=100)
    size: int = Field(ge=1, le=30)
    area: str = Field(min_length=2, max_length=80)
    camp_code: str = Field(pattern=ID_RE)
    contact: Optional[str] = Field(default=None, max_length=20)
    special_needs: str = "NONE"
    force: bool = False   # volunteer confirms "this is a different family" after duplicate warning

    @field_validator("ref_name", "area")
    @classmethod
    def clean(cls, v):
        v = re.sub(r"\s+", " ", v).strip()
        if len(v) < 2 or re.search(r"[<>{}]", v):
            raise ValueError("invalid text")
        return v

    @field_validator("contact")
    @classmethod
    def phone(cls, v):
        if v in (None, ""):
            return None
        digits = re.sub(r"[\s\-+]", "", v)
        if not digits.isdigit() or not 7 <= len(digits) <= 15:
            raise ValueError("contact must be a phone number (7-15 digits)")
        return digits

    @field_validator("special_needs")
    @classmethod
    def needs(cls, v):
        if v not in SPECIAL_NEEDS:
            raise ValueError(f"special_needs must be one of {sorted(SPECIAL_NEEDS)}")
        return v


class TokenIssueIn(BaseModel):
    household_id: str = Field(pattern=ID_RE)
    package_code: str = "FLOOD_RELIEF_KIT"
    quantity: int = Field(default=1, ge=1, le=5)
    valid_days: int = Field(default=14, ge=1, le=60)


class VerifyIn(BaseModel):
    envelope: dict


class RevokeIn(BaseModel):
    reason: str = Field(min_length=3, max_length=200)


class CampIn(BaseModel):
    code: str = Field(pattern=r"^[A-Z0-9\-]{3,20}$")
    name: str = Field(min_length=3, max_length=120)
    area: str = Field(min_length=2, max_length=80)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    distance_km: float = Field(default=5, ge=0, le=500)
    affected_people: int = Field(default=0, ge=0, le=1_000_000)
    active: bool = True

    @field_validator("name", "area")
    @classmethod
    def clean_text(cls, v):
        v = re.sub(r"\s+", " ", v).strip()
        if re.search(r"[<>{}]", v):
            raise ValueError("invalid characters")
        return v


class AllocateIn(BaseModel):
    camp_code: str = Field(pattern=ID_RE)
    package_code: str = "FLOOD_RELIEF_KIT"
    quantity: int = Field(ge=0, le=1_000_000)   # absolute allocation (set)


class ApproveIn(BaseModel):
    camp_code: str = Field(pattern=ID_RE)
    package_code: str = "FLOOD_RELIEF_KIT"
    quantity: int = Field(ge=1, le=1_000_000)   # additional stock approved by a human


class DeviceIn(BaseModel):
    device_id: str = Field(pattern=ID_RE)
    public_key: str = Field(pattern=HEX64)


class EventIn(BaseModel):
    event_id: str = Field(pattern=ID_RE)
    token_id: str = Field(pattern=ID_RE)
    device_id: str = Field(pattern=ID_RE)
    volunteer_id: str = Field(pattern=ID_RE)
    camp_id: str = Field(pattern=ID_RE)
    ts: str = Field(max_length=40)
    counter: int = Field(ge=1)
    prev_hash: str = Field(pattern=HEX64)
    verification: str = Field(pattern=r"^(OFFLINE_CACHED|ONLINE)$")
    hash: str = Field(pattern=HEX64)
    signature: str = Field(pattern=r"^[0-9a-f]{128}$")


class ConfirmIn(BaseModel):
    event_id: str = Field(pattern=ID_RE)
    method: str = Field(pattern=r"^(PIN|WITNESS|VOLUNTEER_ATTESTED)$")
    pin_hash: Optional[str] = Field(default=None, pattern=HEX64)
    witness_name: Optional[str] = Field(default=None, max_length=80)
    confirmed_at: str = Field(max_length=40)


class UploadIn(BaseModel):
    device_id: str = Field(pattern=ID_RE)
    events: List[EventIn] = Field(max_length=500)
    confirmations: List[ConfirmIn] = Field(default_factory=list, max_length=500)
    pending_count: int = Field(default=0, ge=0, le=100000)   # events still queued on the device after this upload


class HeartbeatIn(BaseModel):
    device_id: str = Field(pattern=ID_RE)
    pending_count: int = Field(ge=0, le=100000)


class ResolveIn(BaseModel):
    resolution: str = Field(min_length=3, max_length=300)
