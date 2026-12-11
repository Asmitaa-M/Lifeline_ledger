"""Lifeline Ledger API. Run:  uvicorn main:app --reload --port 8000"""
import os
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from database import Base, engine, SessionLocal
import models  # noqa: F401  (registers tables)
from routes import auth, households, tokens, redemptions, sync, stock, camps, dashboard, audit, keys

Base.metadata.create_all(bind=engine)

@asynccontextmanager
async def lifespan(_app):
    # First run: create keys, packages and (unless LL_AUTO_SEED=0) fictional demo data.
    from seed import seed_demo
    with SessionLocal() as db:
        seed_demo(db, with_demo_data=os.getenv("LL_AUTO_SEED", "1") == "1")
    yield


app = FastAPI(title="Lifeline Ledger API", version="1.0.0", lifespan=lifespan,
              description="Offline-first, cryptographically verifiable disaster-relief distribution. Demo data is fictional.")

origins = [o for o in os.getenv("LL_CORS_ORIGINS", "http://localhost:5173,http://localhost:4173,http://127.0.0.1:5173,http://127.0.0.1:4173").split(",") if o]
app.add_middleware(CORSMiddleware, allow_origins=origins,
                   allow_origin_regex=r"^https?://(192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$",
                   allow_methods=["*"], allow_headers=["*"])


@app.middleware("http")
async def security_headers(request: Request, call_next):
    resp = await call_next(request)
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["X-Frame-Options"] = "DENY"
    resp.headers["Referrer-Policy"] = "no-referrer"
    resp.headers["Cache-Control"] = "no-store"
    return resp


for r in (auth, households, tokens, redemptions, sync, stock, camps, dashboard, keys):
    app.include_router(r.router)
app.include_router(audit.router)
app.include_router(audit.public)


@app.get("/api/health")
def health():
    return {"status": "ok", "service": "lifeline-ledger"}
