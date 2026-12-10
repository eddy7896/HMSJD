# Phase 0 plan: foundation

Purpose: tasks and gate for Phase 0.
Status: under way, 2026-11-30.

## Goal
A repository that checks its own rules, and proof that the two riskiest technical choices work.

## Starting point
| Fact | Evidence |
|---|---|
| No product code | At the start the repository held only `documentation/` (2026-11-30) |
| At the start: Node 20.20.2, Flutter 3.47.5 | [environment.md](environment.md) |
| GitHub repository empty and public; the owner keeps it public | `gh repo view`, 2026-11-30; [ADR-0013](decisions/ADR-0013-branching-release.md) |

## Order
Documents, checks and workflow first (Gates 3 to 5). Then the two spikes, because a failure would change the design. Then skeletons and shared foundations.

## Tasks
| ID | Task | Size | Acceptance | Depends on | Status |
|---|---|---|---|---|---|
| P0-1 | Node 26, workspace, formatter, linter, named scripts | M | Commands run and are listed in `AGENTS.md` | Gate 3 | done |
| P0-2 | Documents and ADRs | M | Gate 3 approved | Gate 2 | done |
| P0-3 | Drift check, evals, golden set | L | E-DOC, E-HAL, E-SEC; each shown failing first | P0-2 | done |
| P0-4 | Branching, CI, pull request template, local hook | M | E-BRANCH, E-CI | P0-3 | done |
| P0-7 | Trial (M1): Nastaliq in staff web app and browser-to-PDF A4 print | M | Urdu and two-page A4 print confirmed against the [ADR-0004](decisions/ADR-0004-stack-and-boundaries.md) and [ADR-0020](decisions/ADR-0020-staff-web-first.md) conditions; written result with screenshots and a printed page | Gate 5 | todo |
| P0-8 | Trial (M1): persistent browser storage and PIN-unlocked encryption | M | Written result on desktop and low-cost Android Chrome; unsent records survive restart and stay encrypted without PIN | Gate 5 | todo |
| P0-5 | Skeletons of API, staff web app (`apps/staff-web`) and public page; local stack; `.env.example` | L | Each builds and tests; one command starts the stack | P0-7, P0-8 | todo |
| P0-6 | Permissions, contracts, translations, tokens (Dart client deferred) | L | E-RBAC, E-API, E-I18N, E-RTL, E-DS | P0-5 | todo |
| P0-9 | Tenancy, identity, audit, money type | L | E-TEN, E-AUTH, E-AUD, E-FIN base | P0-6 | todo |

## Owner decisions needed
None open. OD-7.5 was answered on 2026-11-30 ([ADR-0007](decisions/ADR-0007-money-funds-approvals-time.md)).

## Risks
| Risk | Mitigation |
|---|---|
| Nastaliq fails on phones or in PDF | P0-7 before screens |
| Encrypted storage fails on old phones | P0-8 before the app skeleton |
| A secret or personal data reaches the public repository | Check before the first push and in CI |
| `main` is unprotected by the owner's choice ([ADR-0013](decisions/ADR-0013-branching-release.md)) | CI and local hook; owner can switch protection on later |
| No pilot mosque | Owner starts looking now |

## Gate
E-DOC, E-HAL, E-SEC, E-BRANCH, E-CI, E-TEN, E-AUTH, E-RBAC, E-AUD, E-API, E-FIN base, E-I18N, E-RTL, E-DS pass; both spike results written. Evidence goes in `documentation/phase0_gate.md` (planned).
