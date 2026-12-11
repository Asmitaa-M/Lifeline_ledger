"""Transparent, rule-based allocation recommendations. NOT machine learning.

Every number is explained. The output is advice for a human approver; it never denies
any household anything.
"""
import math
from sqlalchemy.orm import Session
from sqlalchemy import func
import models

KIT = "FLOOD_RELIEF_KIT"
PEOPLE_PER_KIT = 4
WEIGHTS = {"shortage": 40, "coverage_gap": 15, "vulnerability": 20, "population": 15, "distance": 10}


def recommend(db: Session, package_code: str = KIT):
    camps = db.query(models.Camp).filter_by(active=True).all()
    rows = []
    for c in camps:
        hh = db.query(func.count(models.Household.id), func.coalesce(func.sum(models.Household.size), 0)) \
               .filter(models.Household.camp_code == c.code).one()
        reg_hh, reg_people = hh[0], int(hh[1])
        vulnerable = db.query(func.count(models.Household.id)).filter(
            models.Household.camp_code == c.code, models.Household.special_needs != "NONE").scalar()
        st = db.query(models.Stock).filter_by(camp_code=c.code, package_code=package_code).first()
        allocated, distributed = (st.allocated, st.distributed) if st else (0, 0)
        people = max(c.affected_people or 0, reg_people)
        kits_needed = max(reg_hh, math.ceil(people / PEOPLE_PER_KIT))
        remaining = allocated - distributed
        unmet = max(0, kits_needed - distributed)
        shortage = max(0, unmet - max(0, remaining))
        rows.append(dict(camp=c, reg_hh=reg_hh, people=people, vulnerable=vulnerable, allocated=allocated,
                         distributed=distributed, remaining=remaining, kits_needed=kits_needed, unmet=unmet, shortage=shortage))
    max_people = max([r["people"] for r in rows] + [1])
    max_dist = max([r["camp"].distance_km or 0 for r in rows] + [1])
    out = []
    for r in rows:
        c = r["camp"]
        need = max(r["kits_needed"], 1)
        v_share = r["vulnerable"] / r["reg_hh"] if r["reg_hh"] else 0
        parts = {
            "shortage": WEIGHTS["shortage"] * min(1, r["shortage"] / need),
            "coverage_gap": WEIGHTS["coverage_gap"] * min(1, r["unmet"] / need),
            "vulnerability": WEIGHTS["vulnerability"] * min(1, v_share / 0.5),   # 50%+ vulnerable = full marks
            "population": WEIGHTS["population"] * r["people"] / max_people,
            "distance": WEIGHTS["distance"] * (c.distance_km or 0) / max_dist,
        }
        score = round(sum(parts.values()), 1)
        label = "HIGH" if score >= 60 else "MEDIUM" if score >= 35 else "LOW"
        suggested = (r["shortage"] + math.ceil(0.10 * r["unmet"])) if r["shortage"] > 0 else 0
        why = [
            f"{r['people']} people need about {r['kits_needed']} kits (1 kit per {PEOPLE_PER_KIT} people, at least 1 per household).",
            f"{r['distributed']} already distributed, {max(0, r['remaining'])} left in stock -> estimated shortage {r['shortage']}.",
            f"{r['vulnerable']} of {r['reg_hh']} registered households need special assistance ({round(v_share * 100)}%).",
            f"Camp is {c.distance_km} km from the depot (farther = slower resupply).",
        ]
        if suggested:
            why.append(f"Suggest +{suggested} kits (shortage + 10% buffer on unmet need). Needs human approval.")
        else:
            why.append("Current stock covers estimated need. No extra stock suggested.")
        out.append({
            "camp_code": c.code, "camp_name": c.name, "area": c.area, "priority_score": score, "priority": label,
            "affected_people": r["people"], "registered_households": r["reg_hh"], "vulnerable_households": r["vulnerable"],
            "kits_needed": r["kits_needed"], "allocated": r["allocated"], "distributed": r["distributed"],
            "remaining": r["remaining"], "estimated_shortage": r["shortage"], "suggested_additional": suggested,
            "breakdown": {k: round(v, 1) for k, v in parts.items()}, "explanation": why,
            "requires_human_approval": True,
        })
    out.sort(key=lambda x: -x["priority_score"])
    return {"method": "rule-based weighted score (transparent, not ML)", "weights": WEIGHTS,
            "disclaimer": "Advisory only. A human must approve; no beneficiary is ever denied by this score.",
            "recommendations": out}
