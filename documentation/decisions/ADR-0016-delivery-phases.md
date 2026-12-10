# ADR-0016: Delivery phases for the first release

- **Status:** Accepted (2026-11-30, owner, Gate 2)
- **Plan / module:** Whole first release
- **Builds on:** ADR-0001 to ADR-0015
- **Origin:** Proposed by the assistant

## Context
No pilot mosque exists. The owner has no deadline. The riskiest unknowns are Nastaliq rendering and printing, and encrypted offline storage.

## Decision
| Phase | Goal | What can be tried |
|---|---|---|
| 0 Foundation | Documents, checks, CI, skeletons, isolation, sign-in, permissions, audit, money type; spikes for Nastaliq and encrypted storage | Spike results |
| 1 *Chanda* | Households and *chanda*, online and offline, fund balances and corrections | A treasurer records collections on a phone |
| 2 Cash and spending | Cash counts, vouchers, photos, approvals, transfers | A full week of mosque entries |
| 3 Transparency | Monthly report, A4 print, publication, public page | A published month |
| 4 Pilot readiness | Production server, backups and restore drill, SMS billing, lawyer review, Urdu review | A real mosque can start |

1. The first release is Phases 0 to 4. Phase 1 can be shown to a possible pilot mosque with made-up data.
2. No real data before every Phase 4 item is done.
3. Rules that become guardrails and checks: (a) clients never reach the database; (b) no cross-mosque access; (c) deny by default; (d) money in integer paise; (e) ledger and audit are append-only; (f) financial writes record once; (g) restricted funds never transfer out; (h) no self-approval; (i) public output holds totals only; (j) no secrets or personal data in the repository or logs; (k) data stays in India except the Firebase sign-in exception; (l) a queued entry is never silently dropped.

## Alternatives considered
- **Build all of the foundation and screens before anything can be tried:** feedback would come too late.

## Consequences
- Finding a pilot mosque should start now.

## Enforcement
| Rule | Check |
|---|---|
| Phase gates | Gate documents |
| Rules (a) to (l) | Drift rules and tests defined at Gate 4 |

## Open decisions
None.

## Status of the work
Not started.

## Amendment (2026-12-10): proof-of-concept milestones M1–M5 ([ADR-0020](ADR-0020-staff-web-first.md))
For the `apps/staff-web` proof of concept, delivery proceeds in milestones M1 (Foundation and two browser trials), M2 (*Chanda*), M3 (Cash and spending), M4 (Reports and public page), and M5 (Online try-out with made-up data and written review). Phase 4 (pilot readiness and real mosque data) waits until after the Flutter decision.
