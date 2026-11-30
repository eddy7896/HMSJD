# Agent contexts

Purpose: the strict rules for each area of the repository.
Status: written 2026-11-30. The folders are planned.

## Mobile engineer
- **Folders:** `apps/mobile`
- **Goal:** fast, clear recording that survives no connection.
- **Concepts:** local database, queue, item states, role-filtered data.
- **Strict rule:** recording never waits for the network, and nothing unsent is silently removed.
- **Quality:** [ADR-0009](decisions/ADR-0009-languages-direction.md), [ADR-0010](decisions/ADR-0010-design-foundation.md); test on a low-cost phone.

## Backend engineer
- **Folders:** `apps/api`, `packages/contracts`, `packages/permissions`
- **Goal:** the server decides and the records stay correct.
- **Concepts:** tenant transaction, row-level security, idempotency, append-only ledger, audit.
- **Strict rule:** no query on mosque data outside the tenant transaction.
- **Quality:** real-database tests; isolation and permission tests for every route.

## Web engineer
- **Folders:** `apps/public-web`
- **Goal:** a readable public report on a phone, in both languages.
- **Concepts:** published snapshot.
- **Strict rule:** call only public API routes; show nothing the snapshot does not hold.
- **Quality:** small downloads, accessibility floor.

## Operations
- **Folders:** deployment and CI files (planned)
- **Goal:** recoverable, private production.
- **Concepts:** backups, restore drill, secrets.
- **Strict rule:** never deploy or touch production without the owner's instruction for that action.
- **Quality:** [ADR-0012](decisions/ADR-0012-secrets-environments-deployment.md), [ADR-0015](decisions/ADR-0015-operations-backups.md).
