# System architecture

Purpose: the parts of the system, their boundaries and how they are deployed.
Status: design accepted 2026-11-30 (Gate 2). Nothing is built.

## Summary
An Android staff app and a public web page call one API. Only the API reaches PostgreSQL and file storage. Diagrams of the system and the main request are in [ADR-0004](decisions/ADR-0004-stack-and-boundaries.md); the data model is in [ADR-0006](decisions/ADR-0006-data-model.md). All parts below are **planned**.

## Parts
Stack, users and rejected alternatives: the table in [ADR-0004](decisions/ADR-0004-stack-and-boundaries.md).

| Planned path | Part |
|---|---|
| `apps/mobile` | Staff app |
| `apps/api` | API, setup command, PDF reports |
| `apps/public-web` | Public monthly page |
| `packages/contracts` | API description and generated clients |
| `packages/permissions` | Role matrix |

Shared platform: translation files ([ADR-0009](decisions/ADR-0009-languages-direction.md)) and design tokens ([ADR-0010](decisions/ADR-0010-design-foundation.md)). Their location is set in task P0-6.

## Boundaries
Defined in [ADR-0004](decisions/ADR-0004-stack-and-boundaries.md); enforced as [guardrails](guardrails.md).

## Where to read more
| Topic | Home |
|---|---|
| Mosque isolation | [ADR-0001](decisions/ADR-0001-tenancy-isolation.md) |
| Sign-in | [ADR-0002](decisions/ADR-0002-identity-firebase-auth.md) |
| Roles | [ADR-0003](decisions/ADR-0003-authorization-matrix.md) |
| API contract | [ADR-0005](decisions/ADR-0005-api-contract.md) |
| Offline and sync | [ADR-0008](decisions/ADR-0008-offline-sync.md) |
| Deployment and secrets | [ADR-0012](decisions/ADR-0012-secrets-environments-deployment.md) |
| Backups and operations | [ADR-0015](decisions/ADR-0015-operations-backups.md) |

## Planned paths (do not exist yet)
Registered in `tools/checks/drift-config.json`: `apps`, `packages`, `.env.example`, `documentation/task_runs`, `documentation/phase0_gate.md`, `documentation/phase1_plan.md`.
