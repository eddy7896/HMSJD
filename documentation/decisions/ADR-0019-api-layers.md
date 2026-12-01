# ADR-0019: API layers and one shared permission check

- **Status:** Accepted (2026-12-01, owner, code rules question CR-1)
- **Plan / module:** Phase 0, tasks P0-5 and P0-9
- **Builds on:** ADR-0003, ADR-0004
- **Origin:** Proposed by the assistant, chosen by the owner

## Context
The API holds every rule and all data access. A check repeated in each route can be forgotten, and business rules mixed with database code are harder to test.

## Decision
1. Routes parse input, call one service and shape the reply. They do not query the database or hold business rules.
2. Services hold business rules.
3. Repositories hold database queries.
4. One shared layer verifies the token, membership and the permission matrix. Each route declares the right it needs. Public routes are an explicit list.

## Alternatives considered
- **Modules mixing these, with checks in each route:** fewer files, but checks are repeated and easier to miss.

## Consequences
- More files for a small feature.
- A route with no declared right and not on the public list must be refused.

## Enforcement
| Rule | Check |
|---|---|
| Routes do not reach the database | Import rules, added in P0-5 |
| Every route is checked or listed as public | E-AUTH, E-RBAC, added in P0-9 |

## Open decisions
None.

## Status of the work
Not built.
