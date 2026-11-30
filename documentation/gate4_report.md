# Gate 4 report: checks

Purpose: what was run for Gate 4 and what it does not prove.
Status: 2026-11-30, run locally on Node 20.20.2, nothing committed.

## What was run
| What | Result |
|---|---|
| New rule tests against an empty stand-in, before the rules were written | 11 of 12 failed. The one that passed checks that matches are not printed, which an empty stand-in satisfies |
| Kit check tests, copied unchanged except import paths | 19 passed |
| `npm run check:drift` on the repository | 0 errors, 0 warnings |
| `npm run eval` | 11 passed, 0 failed, 10 todo |
| `npm run test:checks` | 31 passed, 0 failed |
| Drift check on a throwaway copy with planted mistakes | 8 errors, one for each of: missing path, banned dependency, placeholder, key-like string, unknown ADR, Firebase data import, floating point money, left or right layout |

The spec evals were not run against a stand-in first. Each has a case that feeds it a wrong copy of its input.

## Rules without a running check
| Rule | Waits for |
|---|---|
| 2 mosque isolation | P0-9 |
| 5 append-only and audit | P0-9, P1-3a |
| 6 record once, never dropped | P1-3b |
| 9 public totals only | P3-1 |
| 11 data stays in India | review only |

Other rules have only a document or pattern check today; see `evals/rules-coverage.json`.

## Not proven
CI; any product behaviour; any AI agent's golden-set score; completeness of the secret and personal-data patterns (they do not find names or text in images).

## Owner actions
None needed to pass this gate.
