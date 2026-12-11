# Seven-slide deck content — Lifeline Ledger (Team Z Shield)

**Slide 1 — The problem: relief fails when the network fails**
* Floods and cyclones take down connectivity exactly when relief is distributed.
* Paper lists and online-only welfare systems both break → duplicate claims, ghost beneficiaries, diverted stock, no evidence for donors.
* *Evidence to cite (verify the exact figures before presenting; we deliberately include none):* NDMA (ndma.gov.in), Tamil Nadu SDMA (tnsdma.tn.gov.in), CAG audit reports on relief schemes (cag.gov.in), UNDRR Sendai Framework (undrr.org).

**Slide 2 — Our idea: tamper-proof relief, even offline**
* Signed QR vouchers → verified on the phone with cached public keys → device-signed, hash-chained redemption log → sync → conflict detection → public audit.
* Tagline: "When the network goes down, the fraud goes up."

**Slide 3 — How it works (architecture)**
* Diagram from `ARCHITECTURE.md`: Authority (FastAPI/SQLite/keyring) ⇄ PWA phones (IndexedDB, Ed25519) ⇄ Donor audit page.
* Trust chain: root key → delegate keys → vouchers; each phone has its own key.

**Slide 4 — Live demo (5 min)**
* Register → signed QR → valid scan → tampered QR rejected → airplane-mode redemption → copied voucher on second phone → sync reveals conflict → stock & audit → allocation.
* Screenshots as backup.

**Slide 5 — Security, honestly**
* Prevented: forgery, edits, silent history deletion, stock tampering (detected by re-verification).
* Not preventable offline: a copied voucher on two disconnected phones → we detect, attribute (device + volunteer + time) and reconcile; never delete evidence.
* Privacy: no national ID, IDs-only QR, keyed hashes, aggregate-only donor views. Merkle root = integrity, not truthfulness.

**Slide 6 — Innovation & feasibility**
* Offline-first cryptographic verification (not blockchain): no tokens, no consensus, runs on any phone browser.
* Explainable, human-approved allocation instead of black-box AI.
* Working MVP: 52 automated tests (20 backend, 32 frontend) incl. an airplane-mode simulation against the real server.
* Runs on a laptop + phones; PostgreSQL-ready; PWA, no app-store dependency.

**Slide 7 — Roadmap & ask**
* Next: peer-to-peer spent-list sync at a camp, hardware-backed keys, Tamil/Hindi + accessibility, KMS-held root key, NGO pilot.
* Ask: a pilot partner (SDMA / NGO), mentoring on field security review.
* Closing line: **"Even when the network fails, accountability doesn't."**
