# Eval plan

Purpose: which checks prove which rules, and when they run.
Status: 2026-11-30. Gate 4 checks run locally with `npm run check`. CI (`.github/workflows`) runs the same commands; a check counts as live once it has passed in CI (see the [Gate 5 report](gate5_report.md)).

## What runs now
| Check | Covers | Where |
|---|---|---|
| Drift: paths, banned dependencies, placeholders, secrets, workflow structure, entry file | E-DOC, E-SEC | `tools/checks/drift-check.mjs` |
| Project rules: ADR integrity, cited IDs, glossary, replaced terms, hub data, client database libraries, Firebase data imports, floating point money, left and right layout, email addresses and Indian mobile numbers | E-DOC, E-SEC, parts of E-API, E-FIN, E-RTL | `tools/checks/project-rules.mjs` |
| Design tokens: contrast, sizes, generated files current; pattern scan of CSS and web markup (not Dart) | E-DS | `tools/checks/design-check.mjs` |
| Role matrix and fund rules as written, rule coverage, golden set | document parts of E-RBAC and E-FIN; E-DOC, E-HAL | `evals/spec.test.mjs` |
| Branch names and targets, area ownership, local push guard | E-BRANCH | `tools/checks/branch-policy.mjs`, `tools/checks/pre-push.mjs` |
| Every commit: authors, messages, added lines | E-SEC | `tools/checks/history-scan.mjs` |
| Required CI jobs, commands, pinned actions | E-CI | `evals/ci.test.mjs` |
| Node and pnpm versions agree, CI installs from the lockfile, format and lint fail on bad code | E-TOOL | `tools/checks/toolchain.test.mjs` |
| Tests that each check fails on bad input | all of the above that are scripts | `tools/checks` and `evals` test files |

Code rules scan `apps` and `packages`, which do not exist yet, so on the real repository they currently check nothing. They are pattern matches and can miss things. Not built: tenant-scope, version-pin, generated-file freshness, hard-coded colour, analytics beyond the banned list, storage-credential and translation checks. They come with the code they check. Which rules have no running check: `evals/rules-coverage.json`.

## Layers
| Layer | Status | Runs |
|---|---|---|
| Drift check | Local | Every pull request, weekly |
| Spec and invariant evals | Local | Every pull request |
| Agent golden set | Written; no agent graded yet | Monthly and on document or model change |
| Tests (unit, integration on real PostgreSQL, contract, end to end, security) | With each feature | Every pull request; end to end before release |

## Catalogue
"First live" is the phase in which the real behaviour can be tested. At Gate 4, rules that have no code yet get only checks that can fail today.

| ID | Proves | Guardrail | First live |
|---|---|---|---|
| E-DOC | Document invariants, ADR integrity, links | G14 | Gate 4 |
| E-HAL | Golden set | all | Gate 4 |
| E-SEC | No secrets committed; secret files ignored | G8 | Gate 4 |
| E-BRANCH | Branch policy | G14 | Gate 5 |
| E-CI | CI runs every required job | G14 | Gate 5 |
| E-TOOL | Pinned tools agree; format and lint can fail | G14 | Phase 0 |
| E-TEN | Mosque isolation, per route, real database | G1 | Phase 0 |
| E-AUTH | Token checks; test tokens rejected in production | G2 | Phase 0 |
| E-RBAC | Role matrix, deny by default | G2 | Phase 0 |
| E-AUD | Audit in the same transaction; rows unalterable | G7 | Phase 0 |
| E-API | Validation, error shape, rate limit, contract freshness | G5, G13 | Phase 0 |
| E-FIN | Integer money, append-only, fund rules, no overdraft under concurrency | G6 | Phase 0 and 1 |
| E-I18N, E-RTL | Same keys in both languages; no left/right layout | ADR-0009 | Phase 0 |
| E-DS | Token contrast and sizes; web code design scan | ADR-0010 | Tokens: Phase 0, in `npm run check`; code: with each interface |
| E-SYNC | Record once, nothing lost, conflicts | G9 | Phase 1 |
| E-HH | Household fields and rules | G8 | Phase 1 |
| E-PRIV | Restricted fields never reach a role; no personal data in logs | G4, G8 | Phase 1 |
| E-CASH | Three people, derived total | G3 | Phase 2 |
| E-VCH | Approval counts, no self-approval, paid and rejected states | G3 | Phase 2 |
| E-REP | Publication rules, frozen revisions, public totals only | G10 | Phase 3 |
| E-OPS | Backup age, alert, restore drill | G12 | Phase 4 |

## Review only
Two witness names are two real people; names in free text or photos; welfare lines identifying someone; Urdu wording; screen reader use; data location; lawyer review; scope.

## Cadence
Every pull request: drift, spec evals, relevant tests. Weekly: strict drift and all evals. Monthly: golden set. Each gate: re-audit documents against code. After an incident or hallucination: add a check.

## Rules
A check counts only when it ran in CI, a wrong input made it fail, and a document cites its rule. Never loosen a check without an ADR.
