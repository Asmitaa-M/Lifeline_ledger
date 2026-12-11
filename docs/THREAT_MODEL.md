# Security threat model, privacy & limitations

## Assets
Voucher authenticity · integrity of redemption history · stock accuracy · beneficiary privacy · authority private keys.

## Threats and what the MVP does
| # | Threat | Mitigation | Residual risk |
|---|---|---|---|
| 1 | Forged / edited voucher | Ed25519 signature over canonical payload; delegate cert signed by root | Compromised signing key → rotation + revocation (propagates at next sync) |
| 2 | **Copied voucher used on two offline phones** | Camp-bound voucher; local spent list; spent list refreshed at every sync; server conflict + attribution (device, volunteer, time) | **Cannot be prevented without communication.** Detected after sync; physical goods may already be gone. Mitigate by camp-level controls, small batches, optional peer sync (below) |
| 3 | Volunteer edits/deletes local history | Device-signed events, `prev_hash` chain, counters; server verifies continuity; deleted event ⇒ gap/fork | A wiped phone loses unsynced events (sync often) |
| 4 | Fake/rogue device | Devices must be registered by an authenticated volunteer; admin can revoke devices | A volunteer can register their own phone legitimately; attribution still applies |
| 5 | Volunteer reports another camp's ID to move stock | Server compares claimed camp with volunteer's assigned camp → WRONG_CAMP conflict | Needs human review |
| 6 | Forged upload poisoning a real event ID | Integrity-failed events are logged (audit chain) not stored; idempotency checks the hash | – |
| 7 | Tampering with server DB (stock, events) | `/api/audit/verify` recomputes hashes, signatures, chains, Merkle roots, stock reconciliation | A DB admin with the keyring could rewrite everything; anchor Merkle roots externally (publish/print) |
| 8 | Replay of old sync uploads | `event_id` idempotency + counter continuity | – |
| 9 | Stolen JWT | 24h expiry, camp/role scoping | Stored in `localStorage` (XSS would expose it) — use httpOnly cookies + CSP in production |
| 10 | XSS | React escaping; camp names escaped in map popups; input validation rejects `<>{}` | Add strict CSP headers in production |
| 11 | Brute-force login | PBKDF2-SHA256 (200k) + in-memory throttle | Use a shared store (Redis) + MFA for admins |
| 12 | Clock manipulation | Device `ts` treated as untrusted display data; server keeps `received_at` | Expiry decisions offline use the device clock |
| 13 | Handover confirmation abuse | PIN stored only as hash; method labelled; documented as supporting evidence | 4-digit PIN is weak by design; witness / attestation are weaker evidence |

## Privacy by design
Collected: household reference name, size, area, camp, special-assistance category, optional phone. **Not collected:** Aadhaar or any national ID, exact address, photos.
Vouchers/QR/receipts/public pages contain household IDs only, never names or phones. Phone numbers are stored as a **keyed HMAC** (for duplicate detection only) plus the last 2 digits; hashing a phone number is *not* anonymisation (small keyspace) — treat as personal data. Auditor and public views are aggregate-only (tested).
**Proposed retention:** operational data until the relief operation closes + 90 days for reconciliation; then delete names/contact hashes and keep only aggregate counts and Merkle roots. Not automated in the MVP.

## Algorithm / ML honesty
Allocation is a transparent weighted rule score (weights shown in the UI). It is advisory, needs human approval, and is never used to deny any household.
A Merkle root proves **integrity of committed records, not truthfulness** of what volunteers entered.

## Optional peer synchronisation (designed, not built)
Volunteers at one camp exchange signed "spent-token digests" over QR/Bluetooth/Wi-Fi Direct so a copied voucher is rejected on the second phone when they are near each other. Same event format; merge by token_id; conflicts still resolved server-side. Out of scope for the 48-hour MVP.

## Known limitations / future work
Hardware-backed device keys (Android Keystore / WebAuthn); KMS/HSM for root key and threshold signing; PostgreSQL + migrations (Alembic); httpOnly cookies, CSP, rate limiting on public endpoints; peer sync; automated retention jobs; external anchoring of Merkle roots; accessibility audit (screen reader + Tamil/Hindi localisation); load testing; real-world pilot with a relief NGO.
