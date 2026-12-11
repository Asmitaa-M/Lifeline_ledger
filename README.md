# Lifeline Ledger — Team Z Shield
**"When the network goes down, the fraud goes up. Lifeline Ledger makes relief tamper-proof, even offline."**

Offline-first, cryptographically verifiable disaster-relief distribution: signed QR vouchers, offline verification on the volunteer's phone, device-signed hash-chained redemption logs, sync with duplicate-conflict detection, stock reconciliation, and a privacy-preserving public audit.

> **All names, camps and numbers are fictional demo data (a simulated Chennai flood).** Nothing here is an official statistic.

## Honest status
Everything listed under "What works" is implemented **and covered by automated tests that were run** (see `docs/TEST_REPORT.md`). Things that were **not** verified in a real browser/phone are listed there too (camera scanning, real airplane mode, installed-PWA offline load, visual layout). Please rehearse those on your demo hardware.

## What works
| Area | Status |
|---|---|
| Auth (PBKDF2 passwords, JWT, 5 roles, login throttle) | ✅ tested |
| Household registration, validation, fuzzy duplicate review | ✅ tested |
| Ed25519-signed vouchers, root → delegate key chain, rotation, revocation | ✅ tested |
| QR display / download / print / copy; camera + paste scanner | ✅ (camera needs real-device test) |
| Offline verify + redeem (cached keys, camp-bound, local spent list) | ✅ tested (simulated offline) |
| Device-signed, hash-chained event log in IndexedDB | ✅ tested |
| Sync API: idempotent upload, chain checks, conflict detection, stock update | ✅ tested |
| Stock, reconciliation flags, rule-based allocation (human-approved) | ✅ tested |
| Admin dashboard, charts, Leaflet map; volunteer/auditor/public views | ✅ renders against real API |
| Merkle batches + browser-side proof verification | ✅ tested (Python↔JS parity) |
| PWA service worker (production build) | ⚠️ built; verify offline reload on your device |
| Peer-to-peer (Bluetooth/QR) cross-device spent sync | ❌ future work (architecture notes in `docs/THREAT_MODEL.md`) |

## 1. Prerequisites
Python 3.10+ , Node 18+ (tested: Python 3.12, Node 22).

## 2. Run the backend (Windows PowerShell)
```powershell
cd lifeline-ledger\backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1          # if blocked:  Set-ExecutionPolicy -Scope Process Bypass
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```
First start creates `lifeline.db`, the signing keys (`backend\keys\keyring.json` — **private, git-ignored**) and fictional demo data. API docs: http://localhost:8000/docs
Reset demo data any time: stop the server, then `python seed.py --reset`.

## 3. Run the frontend
```powershell
cd lifeline-ledger\frontend
npm install
npm run dev            # http://localhost:5173  (fast, but NO service worker)
```
**For the offline/PWA demo use the production build** (service workers only run on `localhost` or HTTPS):
```powershell
npm run build
npm run preview        # http://localhost:4173
```
Both proxy `/api` to `http://localhost:8000`.

### Demo accounts (password for all: `Demo@1234`)
| Username | Role | Camp |
|---|---|---|
| `admin` | Authority Admin | all |
| `coord_a` | Camp Coordinator | CAMP-A |
| `volunteer_a1`, `volunteer_a2` | Volunteer | CAMP-A |
| `volunteer_b1` | Volunteer | CAMP-B |
| `auditor` | Auditor / Donor (read-only) | – |

The login page lists them because `LL_DEMO_MODE=1` (default). **Set `LL_DEMO_MODE=0` and change all passwords for anything real.**

### Using phones (camera scanning)
Browsers allow the camera and service workers only on **HTTPS or localhost**. Easiest: run an HTTPS tunnel to the preview server (e.g. `cloudflared tunnel --url http://localhost:4173`, or ngrok) and open that URL on the phone. Plain `http://192.168.x.x` will load the app but **block the camera** — the scanner then falls back to the paste box.

### Two "phones" on one laptop
IndexedDB is per browser profile. Use **two different profiles** (e.g. normal Chrome + Incognito, or Chrome + Edge). The same profile = the same device.

## 4. Run the tests
```powershell
cd backend ; pytest -v                 # 20 backend tests (isolated temp DB + keys)
cd ..\frontend ; npm test              # 32 tests: crypto parity, offline logic, airplane e2e, 21 page renders
```
The frontend e2e/UI tests start their own temporary backend with `python3 -m uvicorn` on ports 8011/8012. On Windows change `python3` to `python` in `src/offline.e2e.test.js` and `src/ui.smoke.test.jsx` if needed.

## 5. How it works (short)
1. **Authority signs** a canonical JSON voucher with a delegate Ed25519 key (certified by the root key). QR = `{v, p:payload, s:signature, k:key_id}`.
2. **Before the field:** a phone presses *Prepare for offline* → caches root/delegate public keys, revocations, camp info, vouchers, spent list; registers its own device key.
3. **Offline:** scan → verify cert chain + signature + expiry + camp + revocation + local spent → write a device-signed event whose `prev_hash` links to the previous one (atomic IndexedDB transaction).
4. **Reconnect:** upload events. Server verifies hash + signature + chain, is idempotent on `event_id`, records conflicts (never deletes), updates stock, writes a hash-chained server audit log.
5. **Audit:** Merkle batches of event hashes; anyone verifies inclusion in their own browser on `/transparency`.

## 6. Folder structure
```
backend/  main.py database.py models.py schemas.py security.py seed.py
          routes/ (auth households tokens redemptions sync stock camps dashboard audit keys)
          services/ (allocation conflict_detector merkle audit_log)   tests/
frontend/ src/services/ (api crypto database offline)  src/components/  src/pages/
docs/     TEST_REPORT.md DEMO_SCRIPT.md PRESENTATION.md ARCHITECTURE.md THREAT_MODEL.md
```
Deviations from the brief: added `routes/keys.py`, `routes/redemptions.py` (conflicts), `services/audit_log.py`, `seed.py`, and `tweetnacl` + `@noble/hashes` in the browser (Ed25519/SHA-256 that work on every phone and over plain http).

## 7. Configuration
| Env var | Default | Meaning |
|---|---|---|
| `LL_DATABASE_URL` | sqlite file | use `postgresql+psycopg://…` later (add the driver) |
| `LL_KEYS_DIR` | `backend/keys` | private keyring location |
| `LL_DEMO_MODE` | `1` | expose demo accounts on the login page |
| `LL_AUTO_SEED` | `1` | create fictional data on first start |
| `LL_CORS_ORIGINS` | localhost dev ports | comma-separated |
| `VITE_API_URL` | (proxy) | API base URL for a deployed frontend |

## 8. Known limitations (read before the Q&A)
See `docs/THREAT_MODEL.md`. The big ones: a copied voucher **can** be accepted by two disconnected phones (we detect/attribute/reconcile, we cannot prevent); device keys live in browser storage (no hardware protection); timestamps from devices are untrusted; the root key sits in a file (use KMS/HSM in production); SQLite and in-memory login throttling are MVP choices.
