# ADR-0014: Testing and evidence

- **Status:** Accepted (2026-11-30, owner, Gate 2)
- **Plan / module:** All phases
- **Builds on:** ADR-0013
- **Origin:** Proposed by the assistant

## Context
Money correctness and mosque isolation must be proven, not assumed.

## Decision
1. Each task writes its evals or tests first and shows them failing.
2. Money, isolation, permissions, idempotency and sync rules are tested against a real PostgreSQL.
3. A task is done when its checks pass and the pull request lists the commands run, their results and what was not run.
4. A check is never weakened to pass without an ADR.
5. Each phase gate includes a manual check on a low-cost Android phone in English and Urdu.

## Alternatives considered
- **Mocked database tests:** they cannot prove row-level security or locking.

## Consequences
- The owner needs a low-cost Android phone for gate checks.

## Enforcement
| Rule | Check |
|---|---|
| Checks run on every pull request | CI |
| Evidence in the pull request | Template, review only |

## Open decisions
None.

## Status of the work
Not built.
