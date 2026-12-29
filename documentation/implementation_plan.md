# Implementation plan

Purpose: phases, tasks and their status.
Status: updated 2026-12-10. Phase 0 / Milestone M1 under way (documents only). Phases follow [ADR-0016](decisions/ADR-0016-delivery-phases.md) and [ADR-0020](decisions/ADR-0020-staff-web-first.md) (first release built as `apps/staff-web` in milestones M1–M5 before Flutter and Phase 4).

Sizes: S up to 1 day, M up to 3, L up to 1 week. Status: todo, doing, done, blocked.

## Phase 0: foundation
Tasks are in [phase0_plan.md](phase0_plan.md).

## Phase 1: *chanda*
| ID | Task | Size | Acceptance | Depends on | Status |
|---|---|---|---|---|---|
| P1-1 | Mosque setup, invites, sign-in end to end | M | E-AUTH, E-TEN; a president invites a treasurer who signs in | P0-9 | done |
| P1-2a | Households: server | M | E-HH, E-AUD | P1-1 | done |
| P1-2b | Households: lane entry screens, offline | L | E-HH, E-I18N; entry works offline | P1-2a, P0-8 | done |
| P1-3a | Funds, opening balances, ledger, reversal: server | L | E-FIN | P1-1 | done |
| P1-3b | *Chanda* recording and sync queue | L | E-SYNC, E-FIN | P1-2b, P1-3a | done |
| P1-3c | Shareable receipt, Hijri date display | M | Receipt shows number after sync; Hijri method chosen first | P1-3b | done |
| P1-4a | Sign-in and registration: API (pending masjid, invites, vice president, verification documents, owner decision, Firebase ID-token verifier) | L | E-AUTH, E-TEN; production refuses test tokens | P1-1 | done |
| P1-4b | Sign-in and registration: staff-web (phone code, Register, Verification card, Members) | L | E-AUTH, E-I18N; unit-tested | P1-4a | done |
| P1-4c | Connect a real Firebase project; emulator and phone pass | M | A real code signs in on a phone; no Google sign-in | P1-4b, Owner | todo |

## Phase 2: cash and spending
| ID | Task | Size | Acceptance | Depends on | Status |
|---|---|---|---|---|---|
| P2-1 | Cash counts with witnesses, offline | L | E-CASH, E-SYNC | P1-3b | done |
| P2-2 | Vouchers and approvals: server | L | E-VCH, E-FIN, E-RBAC | P1-3a | done |
| P2-3 | Bill photos: storage, upload, access | L | E-PRIV; interrupted upload recovers; storage access method recorded | P2-2 | done |
| P2-4 | Voucher and approval screens | L | E-VCH, E-SYNC, E-PRIV | P2-2, P2-3 | done |
| P2-5 | Fund transfers | M | E-FIN | P2-2 | done |

## Phase 3: transparency
| ID | Task | Size | Acceptance | Depends on | Status |
|---|---|---|---|---|---|
| P3-1 | Monthly report, approval, revisions | L | E-REP | P2-4, P2-5 | doing |
| P3-2 | A4 PDF in both languages | M | Printed pages checked | P3-1, P0-7 | doing |
| P3-3 | Public monthly page with QR link | M | E-REP; works on a slow connection | P3-1 | doing |

## Phase 4: pilot readiness
| ID | Task | Size | Acceptance | Depends on | Status |
|---|---|---|---|---|---|
| P4-1 | Check AWS storage; set up backups and alerts | L | E-OPS | Owner AWS account | todo |
| P4-2 | Staging and production on the VPS | L | Deployed from a tag; database port closed | P4-1, domain | todo |
| P4-3 | Restore drill and incident runbook | M | Restore within 1 day, at most 1 hour lost | P4-2 | doing |
| P4-4 | SMS billing, limits and registration check | S | Real code arrives; cost recorded | Owner | todo |
| P4-5 | Lawyer review, retention (OD-11.1) | M | Review recorded; ADR-0011 updated | Owner | todo |
| P4-6 | Urdu review | M | Strings marked reviewed by a named reader | Owner | todo |
| P4-7 | Device, accessibility and security checks | M | Gate document | all | todo |

## Owner tasks outside the code
Branch protection, if wanted later (off by choice, ADR-0013); find a pilot mosque; brand guide; low-cost Android test phone (Phase 0).
