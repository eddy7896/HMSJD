# AGENTS.md: Hamari Masjid

Purpose: the entry point for every AI session.
Status: 2026-12-15. Phase 0–1 foundations are built; Phase 2 and Phase 3 are partly built (API routes, staff-web screens, public page); PRs #1–#61 merged except #57 (open); sign-in and registration (ADR-0023, still Proposed) built in PRs #59–#62 (#62 open), not connected to a real Firebase project.
Approved direction: build the first release as an installable staff web app (`apps/staff-web`, PWA) before moving to Flutter (`apps/mobile`, deferred) ([ADR-0020](documentation/decisions/ADR-0020-staff-web-first.md)).

## What this is
A staff web app proof of concept (`apps/staff-web`, React + Vite PWA; later an Android Flutter app) and a public web page (Next.js) that help a mosque keep separate, trustworthy fund accounts, offline-capable, and publish monthly totals. All rules and data access live in one API (Fastify) over PostgreSQL. Firebase is used for sign-in only. The owner builds alone with AI help and has the final say.

## Read order (highest wins)
1. [Accepted ADRs](documentation/decisions/)
2. [Guardrails](documentation/guardrails.md), [hallucination checks](documentation/hallucination_checks.md)
3. [Architecture](documentation/system_architecture.md), [product rules](documentation/SSOT.md)
4. ADR-0009 and ADR-0010 for language and design; the [design system](documentation/design-system/design-system.md) and its [guardrails](documentation/design-system/guardrails.md) (boards approved), with ADR-0017 still proposed (no brand guide yet)
5. [Code rules](documentation/code_rules.md), then the [implementation plan](documentation/implementation_plan.md)
6. Code

If two disagree, stop and flag it. Rules tagged `[DESIGN]` in the product rules still need the owner's review.

Also: [brief](documentation/project_brief.md), [context](documentation/system_context.md), [modules](documentation/modules/README.md), [agent contexts](documentation/agent_contexts.md), [eval plan](documentation/eval_plan.md), [environment](documentation/environment.md), [glossary](documentation/glossary.md), [live documents](documentation/live_documents.md), [memory](documentation/system_memory.md), [runbook](documentation/runbook.md), [Phase 0](documentation/phase0_plan.md), [Gate 4 report](documentation/gate4_report.md), [Gate 5 report](documentation/gate5_report.md), [PR template](documentation/templates/pull_request.md), [ADR template](documentation/templates/adr.md), [review checklist](documentation/templates/review_checklist.md).

Session state: `documentation/bootstrap_state.json` (until the bootstrap ends) and `documentation/working_preferences.json`.

## Current reality
| Exists | Planned (do not assume it exists) |
|---|---|
| `apps/api`, `apps/staff-web`, `apps/public-web` | `apps/mobile` (deferred) |
| `packages/contracts`, `packages/permissions`, `packages/i18n` | Server deployment, live Postgres drill |
| Project Hub (private page; data in `documentation/hub`) | Product tests, local stack, server deployment |
| Drift check, spec evals, golden set, CI, local push guard (`tools`, `evals`, `.github`) | |
| API PostgreSQL stores, migration runner (`npm run migrate`), each writing request is one transaction (P5-1, P5-2); run on a local Postgres only | Postgres on a server; a real Firebase project connected (owner's step) |
| Opening balances and reversals of cash counts, vouchers and transfers wait for the president (F-4, F-10), with a Funds tab in staff-web showing balances, the ledger and these approvals | |
| Report tab QR code (logo in the middle, `qrcode-generator`) linking to the public month page; Report tab with real monthly totals and president approve-and-publish; the API blocks publishing while vouchers or corrections wait (R-3) | |
| Per-mosque settings (voucher threshold, Hijri ±1 day), voucher revise and money-returned, cash count history with witness signatures (P1-3c, P2-1, P2-2 done; [ADR-0021](documentation/decisions/ADR-0021-bill-photo-access.md)) | |
| Staff-web Collect > Chanda: household search, quick amounts, toast, share receipt; Home action cards for what needs the user (PRs #49, #53); installable shell with service worker | |
| Sign-in and registration (Phases A to C of [ADR-0023](documentation/decisions/ADR-0023-masjid-registration-invitations.md), still Proposed; PRs #59, #61 merged, #62 open): API registration of a pending masjid, invite edit and cancel, verification documents and the owner's decision, vice president role, real Firebase ID-token verifier in the API (env-configured; production refuses test tokens), owner CLI `npm run verify:masjid`, migrations 0010 to 0014; staff-web phone-code sign-in (`@firebase/app` and `@firebase/auth`, tab-only session), Register screen, Verification card, president-only Members tab with WhatsApp or SMS invites. Built and unit-tested only: the real Firebase project is NOT connected, the Firebase emulator and Chrome pass is not done, and no screen has been reviewed on a phone (unverified) | |
| [Design system](documentation/design-system/design-system.md) 0.1.1 (boards approved) and its check | Flutter theme from the design tokens |
| pnpm workspace file, Biome format and lint, version check (ADR-0018) | |

## Commands
Need Node 26.13.1 (`nvm use` reads `.nvmrc`) and pnpm 12.18.0. Run `pnpm install` once.
- `npm run check:drift`: documents, plan, hub data and project rules agree (`npm run check:drift:strict` also fails on warnings)
- `npm run eval`: spec evals and the golden-set grader on ideal answers
- `npm run test:checks`: proves each check fails on bad input
- `npm run check:design`: design tokens meet the design rules, generated files are current, and web code is scanned (`E-DS`; the scan does not read Dart)
- `node tools/checks/design-check.mjs build`: regenerate token files after editing the tokens
- `npm run format`: format `apps` and `packages`; `npm run format:check` only reports
- `npm run lint`: lint `apps` and `packages`
- `npm run test`: evals and check tests (product tests run separately: `npm --prefix apps/api test`, `npm --prefix apps/staff-web test`)
- `docker compose up -d postgres`, then `npm run migrate` and `npm run test:pg` (with `TEST_DATABASE_URL` set): API tests on real PostgreSQL
- `npm run check`: drift, design, format check, lint and test
- `node tools/checks/history-scan.mjs`: scan every commit for keys, email addresses and mobile numbers
- `git config core.hooksPath tools/hooks`: turn on the local push guard (once per clone)
- Grade an agent's answers: `node evals/grade-answers.mjs evals/hallucination-golden.json <answers.json>`

- `npm run verify:masjid -- list | show <id> | approve <id> | reject <id> "<reason>"`: the owner verifies or rejects a masjid straight against the database (needs `DATABASE_URL`)
- `npm run build`: build all workspace packages and apps (`pnpm -r build`)
- `npm run demo`: one click, no Docker: the API with made-up data in memory, staff-web and public-web, then opens both in the browser and prints the sign-in numbers (`--no-open` to skip the browser)
- `npm run dev`: start PostgreSQL (if Docker is running) and all apps (`api` on `:3001`, `staff-web` on `:5173`, `public-web` on `:3000`) via `tools/dev/run-all.mjs`

## Non-negotiable rules
All code also follows the [code rules](documentation/code_rules.md) (approved by the owner, 2026-12-01).

What each rule has today is in `evals/rules-coverage.json`. **Several behaviour rules have no check until their code exists, and CI runs only the checks that exist.** The [eval plan](documentation/eval_plan.md) lists the checks.
1. Clients never reach the database; only the API does. (E-API, drift)
2. No access across mosques. (E-TEN)
3. Deny by default; restricted fields never reach a role. (E-RBAC, E-PRIV)
4. Money is integer paise. (E-FIN)
5. Ledger and audit rows are append-only; every change is audited. (E-FIN, E-AUD)
6. A financial write or synced item records once and is never silently dropped. (E-SYNC)
7. Restricted funds never transfer out. (E-FIN)
8. Nobody approves their own voucher or transfer. (E-VCH)
9. Public output holds totals only. (E-REP)
10. No secrets or personal data in the repository, logs or Project Hub; made-up data until the lawyer's review. (E-SEC; the review is review only)
11. Data stays in India except Firebase sign-in data. (review only)
12. No Firestore or other banned dependency, and no Google sign-in (phone code only, ADR-0023). (drift, firestore-import, google-signin)

## Branching
```
feat|fix|chore/<api|staff-web|mobile|public-web|shared>/<topic>  ->  pull request  ->  main
hotfix/<name>  ->  pull request  ->  main
```
Never push to `main`. The owner merges and deploys. Branch protection is off by the owner's choice ([Gate 5 report](documentation/gate5_report.md)), so rules are enforced by CI and habit, not by GitHub. **The repository is public:** check every file for secrets and personal data before pushing ([ADR-0013](documentation/decisions/ADR-0013-branching-release.md)).

## Anti-hallucination protocol
- Open, grep or run before citing a file, version, API, flag or setting; otherwise write "unverified".
- Use only existing or planned paths. Check the installed version's documentation for libraries.
- Law, prices, limits: link and date, or "unverified".
- Missing requirement: ask. Disagreement: stop and flag.
- Never weaken a check. Confirm before anything hard to undo or visible to others.

## Definition of done
1. Drift check: 0 errors, no new warnings.
2. Relevant evals written first and passing.
3. Isolation and permission tests for every new route.
4. Documents updated, including Current reality.
5. Summary says what was run and not verified, with numbers.
6. Pull request through the branch model, template filled.
7. Project Hub refreshed (plan data, git facts, screens, flows as relevant) and the summary says what changed.

Items that depend on tools not yet built apply from the gate that builds them.

## Cadence
Every pull request: drift, evals, relevant tests. Weekly: strict drift and all evals. Monthly: golden set. Each gate: compare documents with code.
