"""Bootstrap + fictional demo data (Chennai flood simulation). ALL NAMES AND NUMBERS ARE INVENTED.

  python seed.py            -> add demo data if the DB is empty
  python seed.py --reset    -> delete lifeline.db and keys, then re-seed
"""
import json, random, sys, uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from sqlalchemy.orm import Session
import models
from security import (hash_password, create_delegate, root_public, new_keypair, canonical, sign_bytes, sha256_hex,
                      HASH_GENESIS, contact_hash, sign_with_delegate, utc_iso, keyring)
from services.conflict_detector import compute_event_hash, process_event
from services.audit_log import append_audit

DEMO_PASSWORD = "Demo@1234"
CAMPS = [  # fictional camp names at real Chennai localities (coordinates approximate)
    ("CAMP-A", "Velachery Community Hall (Demo)", "Velachery", 12.9815, 80.2180, 6.0, 900),
    ("CAMP-B", "Tondiarpet School Shelter (Demo)", "Tondiarpet", 13.1260, 80.2870, 11.5, 1200),
    ("CAMP-C", "Pallikaranai Relief Centre (Demo)", "Pallikaranai", 12.9380, 80.2130, 9.0, 700),
]
USERS = [  # username, full name, role, camp, volunteer code
    ("admin", "Asha Raman (Authority Admin)", "admin", None, None),
    ("coord_a", "Karthik Subbu (Coordinator, Camp A)", "coordinator", "CAMP-A", None),
    ("volunteer_a1", "Meena Devi (Volunteer, Camp A)", "volunteer", "CAMP-A", "VOL-A1"),
    ("volunteer_a2", "Ravi Kumar (Volunteer, Camp A)", "volunteer", "CAMP-A", "VOL-A2"),
    ("volunteer_b1", "Priya Nair (Volunteer, Camp B)", "volunteer", "CAMP-B", "VOL-B1"),
    ("auditor", "Donor Auditor (Read-only)", "auditor", None, None),
]
FIRST = ["Murugan", "Lakshmi", "Selvam", "Anitha", "Rajan", "Kavitha", "Dinesh", "Revathi", "Gopal", "Sumathi", "Arun",
         "Bharathi", "Ilango", "Janaki", "Kumar", "Malathi", "Natarajan", "Oviya", "Prakash", "Saranya", "Thangam", "Vijay"]
NEEDS = ["NONE"] * 6 + ["ELDERLY", "INFANT", "DISABLED", "PREGNANT", "MEDICAL"]


def seed_demo(db: Session, with_demo_data: bool = True):
    if not db.query(models.Authority).first():
        keyring()
        db.add(models.Authority(key_id="ROOT", name="Relief Authority Root Key (Demo)", public_key=root_public(), is_root=True, status="active"))
        create_delegate(db, "KEY-2026-01", "Delegate issuing key 1 (Demo)")
        db.add_all([models.Package(code="FLOOD_RELIEF_KIT", name="Flood Relief Kit", description="Food, water, hygiene & blanket kit for ~4 people (demo)"),
                    models.Package(code="MEDICAL_KIT", name="Medical Kit", description="First-aid & basic medicines kit (demo)")])
        db.commit()
    if not with_demo_data or db.query(models.User).first():
        return
    for code, name, area, lat, lng, dist, people in CAMPS:
        db.add(models.Camp(code=code, name=name, area=area, latitude=lat, longitude=lng, distance_km=dist, affected_people=people))
    db.flush()
    pw = hash_password(DEMO_PASSWORD)
    for uname, full, role, camp, vcode in USERS:
        u = models.User(username=uname, password_hash=pw, full_name=full, role=role, camp_code=camp)
        db.add(u)
        db.flush()
        if vcode:
            db.add(models.Volunteer(volunteer_code=vcode, user_id=u.id, camp_code=camp))
    db.flush()
    # Stock allocations (fictional). Camp B is deliberately under-supplied to make the allocation demo interesting.
    for camp, alloc in (("CAMP-A", 260), ("CAMP-B", 150), ("CAMP-C", 200)):
        db.add(models.Stock(camp_code=camp, package_code="FLOOD_RELIEF_KIT", allocated=alloc, distributed=0))
    db.flush()
    append_audit(db, "SYSTEM_SEEDED", "system", {"note": "fictional demo data"})

    rnd = random.Random(7)
    now = datetime.now(timezone.utc)
    hh_by_camp = {}
    per_camp = {"CAMP-A": 22, "CAMP-B": 20, "CAMP-C": 14}
    n = 0
    for camp, count in per_camp.items():
        area = next(c[2] for c in CAMPS if c[0] == camp)
        vcode = {"CAMP-A": "VOL-A1", "CAMP-B": "VOL-B1", "CAMP-C": "VOL-A2"}[camp]
        for i in range(count):
            n += 1
            h = models.Household(household_id=f"HH-{n:04d}", ref_name=f"{rnd.choice(FIRST)} family {n}", size=rnd.randint(2, 7), area=area,
                                 camp_code=camp, special_needs=rnd.choice(NEEDS), registered_by=vcode,
                                 registered_at=now - timedelta(days=rnd.randint(1, 5), hours=rnd.randint(0, 20)))
            db.add(h)
            hh_by_camp.setdefault(camp, []).append(h)
    db.flush()
    # Issue vouchers to ~65% of households
    tid = 0
    tokens = []
    for camp, hhs in hh_by_camp.items():
        for h in hhs:
            if rnd.random() < 0.65:
                tid += 1
                issued = now - timedelta(days=rnd.randint(1, 4))
                payload = {"token_id": f"LL-{1000 + tid}", "household_id": h.household_id, "package": "FLOOD_RELIEF_KIT", "quantity": 1,
                           "assigned_camp": camp, "issued_at": utc_iso(issued), "valid_until": utc_iso(now + timedelta(days=14)),
                           "issuer": "KEY-2026-01", "version": 1}
                pb = canonical(payload)
                t = models.Token(token_id=payload["token_id"], household_pk=h.id, household_id=h.household_id, package_code="FLOOD_RELIEF_KIT",
                                 quantity=1, camp_code=camp, key_id="KEY-2026-01", issued_by="seed", issued_at=issued,
                                 valid_until=now + timedelta(days=14), payload_json=pb.decode(), signature=sign_with_delegate("KEY-2026-01", pb))
                db.add(t)
                tokens.append(t)
    db.flush()
    # Simulated devices redeem about half the tokens across the past 5 days (REAL signed, hash-chained events).
    devs = {}
    for dev_id, vcode, camp in (("DEV-SEED-A1", "VOL-A1", "CAMP-A"), ("DEV-SEED-A2", "VOL-A2", "CAMP-A"), ("DEV-SEED-B1", "VOL-B1", "CAMP-B")):
        seed, pub = new_keypair()
        d = models.DeviceKey(device_id=dev_id, public_key=pub, volunteer_code=vcode)
        db.add(d)
        devs[dev_id] = {"seed": seed, "row": d, "counter": 0, "head": HASH_GENESIS, "camp": camp, "vcode": vcode}
    db.flush()

    def make_event(dev, token_id, camp, ts):
        dev["counter"] += 1
        ev = {"event_id": "EV-" + uuid.uuid4().hex[:16], "token_id": token_id, "device_id": dev["row"].device_id, "volunteer_id": dev["vcode"],
              "camp_id": camp, "ts": utc_iso(ts), "counter": dev["counter"], "prev_hash": dev["head"], "verification": "OFFLINE_CACHED"}
        ev["hash"] = compute_event_hash(ev)
        ev["signature"] = sign_bytes(dev["seed"], bytes.fromhex(ev["hash"]))
        dev["head"] = ev["hash"]
        return ev

    # ~half of the CAMP-A / CAMP-B vouchers have been redeemed over the last 5 days (CAMP-C is brand new: no redemptions yet)
    events = []
    for t in sorted(tokens, key=lambda t: t.id):
        if t.camp_code == "CAMP-C" or rnd.random() > 0.5:
            continue
        dev_id = rnd.choice(["DEV-SEED-A1", "DEV-SEED-A2"]) if t.camp_code == "CAMP-A" else "DEV-SEED-B1"
        events.append((now - timedelta(days=rnd.randint(0, 4), hours=rnd.randint(0, 10), minutes=rnd.randint(0, 59)), dev_id, t))
    events.sort(key=lambda e: e[0])   # per-device counters then increase with time
    for ts, dev_id, t in events:
        process_event(db, devs[dev_id]["row"], make_event(devs[dev_id], t.token_id, t.camp_code, ts), "seed")
    # One pre-seeded DOUBLE_REDEMPTION: a copied camp-A voucher accepted by a second offline phone (the live demo uses a fresh voucher).
    first_a = next(((d, t) for _, d, t in events if t.camp_code == "CAMP-A"), None)
    if first_a:
        other = "DEV-SEED-A2" if first_a[0] == "DEV-SEED-A1" else "DEV-SEED-A1"
        process_event(db, devs[other]["row"], make_event(devs[other], first_a[1].token_id, "CAMP-A", now - timedelta(hours=2)), "seed")
    db.commit()
    print(f"Seeded: {n} households, {len(tokens)} vouchers, {len(events)} redemptions. Password for every demo user: {DEMO_PASSWORD}")


if __name__ == "__main__":
    from database import Base, engine, SessionLocal, BASE_DIR
    if "--reset" in sys.argv:
        import security
        engine.dispose()
        for p in (BASE_DIR / "lifeline.db", BASE_DIR / "lifeline.db-wal", BASE_DIR / "lifeline.db-shm", security.KEYRING_FILE):
            Path(p).unlink(missing_ok=True)
        security.reset_keyring_cache()
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as s:
        seed_demo(s)
