# Five-minute demo script

## Setup (do this 30 minutes before)
1. Backend: `uvicorn main:app --port 8000` (fresh data: stop, `python seed.py --reset`, start).
2. Frontend production build: `npm run build; npm run preview` → http://localhost:4173 (or your HTTPS tunnel URL for phones).
3. **Two separate browser profiles** = two phones: **Phone 1** (Chrome) logged in as `volunteer_a1`; **Phone 2** (Incognito/Edge) as `volunteer_a2`. A third window as `admin` on the projector.
4. On each phone: Home → **Prepare for offline** (see "Ready for offline work"). Confirm a pending-free state.
5. Rehearse the *offline toggle*: airplane mode on a real phone, or Chrome DevTools → Network → Offline. The header pill must turn orange "Offline – working locally".
6. Print or keep ready: the root-key fingerprint (Admin → Keys & devices).

## Script (≈5:00)
| Time | Scene | Do | Say |
|---|---|---|---|
| 0:00 | 1 Context | Admin dashboard, point at map & 3 camps | "A simulated Chennai flood: three camps, fictional data. When connectivity dies, paper lists and fraud take over." |
| 0:30 | 2 Register + issue | Phone 1 → Register "Demo Selvam family" (size 5, Velachery) → *Issue voucher now* → QR appears (if the duplicate-review popup appears because the name resembles a seeded family, press "It's a different family" — a nice 5-second talking point about human review) | "The authority key signs this voucher. The QR holds no names — only IDs and a signature." |
| 1:00 | 3 Valid | Phone 1 → Scan → paste QR (**Copy QR data**) → green checklist | "Every check runs on the phone: certificate chain, Ed25519 signature, expiry, camp, revocation, spent list." |
| 1:30 | 4 Tamper | Click **Demo: tamper with this QR** → red "BAD SIGNATURE" | "Change quantity from 1 to 5 — rejected. The signature covers the exact bytes." |
| 2:00 | 5 Offline | Airplane mode on Phone 1 → scan again → **Hand over & redeem** → success banner "Verified with cached keys" → Receipt → PIN `2468` | "No internet. Redemption is signed by this device and chained to the previous event." |
| 2:45 | 6 Copied voucher | Phone 2 (offline too) → paste the **same** QR data → accepted | "Be honest: two disconnected phones can't know about each other. A copied voucher is accepted twice offline — nobody can prevent that without communication. What we do is make it **detectable, attributable and reconcilable**." |
| 3:15 | 7 Sync | Turn networks back on → both phones auto-sync (or press Sync) → banner "1 conflict" | "Phone 1 accepted. Phone 2 is flagged." → Admin → **Conflicts**: DOUBLE_REDEMPTION, both events, both devices, volunteers. "Nothing is deleted." |
| 3:45 | 8 Stock + audit | Admin → Stock (duplicate-excess flagged) → Audit → **Run full verification** → green; **Commit new batch** | "Stock reconciles against signed redemptions: the extra kit is visible as leakage." |
| 4:15 | 9 Smart allocation | Admin → Allocation → open Camp B card | "Transparent weighted score — not AI. It explains itself and a human approves; it never denies a household." Click **Approve**. |
| 4:45 | Close | Public page `/transparency`: paste an event hash → verified in the browser | "Donors verify without seeing personal data. **Even when the network fails, accountability doesn't.**" |

## If something fails live
* Camera won't start → use the paste box (this is what the script uses anyway).
* Phone 2 doesn't see the conflict → Admin → Keys & devices: confirm both devices registered; press Sync again.
* Wrong state → `python seed.py --reset`, restart backend, re-run *Prepare for offline* on both phones.

## Backup video (record the night before)
Screen-record at 1080p (OBS / Xbox Game Bar `Win+G`) following the table above, once with the real offline toggle. Record voice-over separately if the room is noisy. Export MP4 (H.264), keep a copy on a USB stick and phone. Also save screenshots of: valid scan, tamper rejection, conflict page, audit "all checks passed", allocation card.
Reserve data: `python seed.py --reset` always recreates the same shape (1 pre-seeded conflict CF-0001, Camp B under-supplied).
