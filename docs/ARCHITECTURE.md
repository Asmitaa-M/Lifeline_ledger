# Architecture

```mermaid
flowchart LR
  subgraph Authority["Authority backend (FastAPI + SQLite)"]
    KR[(Keyring file<br/>root + delegate PRIVATE keys)]
    API[REST API<br/>auth · households · tokens · sync · stock · audit]
    DB[(SQLite<br/>15 tables)]
    AL[Hash-chained<br/>audit log]
    MK[Merkle batches]
    API --- DB
    API --> AL --> MK
    KR -. signs vouchers .-> API
  end
  subgraph Phone["Volunteer phone (React PWA)"]
    SW[Service worker<br/>app shell cache]
    IDB[(IndexedDB<br/>keys · vouchers · spent · events)]
    V[Offline verifier<br/>Ed25519 + cert chain]
    L[Device-signed<br/>hash-chained ledger]
    SW --- V
    V --> L --> IDB
  end
  Donor[Auditor / public page<br/>verifies Merkle proofs in-browser]
  API -- "1. bundle: PUBLIC keys, revocations, vouchers" --> IDB
  L -- "3. upload events (idempotent)" --> API
  API --> Donor
  QR((Signed QR voucher)) -- "2. scan (no network)" --> V
```

**Trust chain:** root key → signs delegate certificates → delegates sign vouchers → phones verify with only the root public key + certificates. Each phone has its own key that signs its event chain; the server stores the device public key at registration.

**Event format (signed bytes = SHA-256 of canonical JSON):**
`{v:1, event_id, token_id, device_id, volunteer_id, camp_id, ts, counter, prev_hash, verification}` → `hash`, `signature = Ed25519(hash)`.

**Canonical JSON:** sorted keys, no spaces, ASCII-only escapes — implemented identically in `backend/security.py` and `frontend/src/services/crypto.js` (cross-checked by a shared test vector).

## Data model (15 tables)
users · volunteers · camps · packages · households · authorities (keys) · tokens · device_keys · redemptions · stock · conflicts · audit_events · merkle_roots · handover_confirmations · revocations.
