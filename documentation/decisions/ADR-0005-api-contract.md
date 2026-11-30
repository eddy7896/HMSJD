# ADR-0005: One versioned API contract

- **Status:** Accepted (2026-11-30, owner, Gate 2)
- **Plan / module:** Phase 0 foundation
- **Builds on:** ADR-0004
- **Origin:** Decided by the owner (gateway, `/api/v1`, idempotency); details proposed by the assistant

## Context
Old app versions will stay on phones and may hold queued entries for days. The gateway is a part of the API app, not a separate service.

## Decision
1. REST with JSON under `/api/v1`, described by one committed OpenAPI file.
2. Every request body, query and path value is validated; unknown fields are rejected.
3. Errors use one envelope: a stable code, a request ID and safe details. Messages are translated in the client.
4. Lists use cursor pagination with a maximum page size.
5. Financial writes and sync batches require an `Idempotency-Key`. Every queued item also has its own client-made unique ID, so a rebuilt batch cannot record twice.
6. The same key with a different body is rejected. Keys and item IDs are scoped to the mosque and kept as long as the records.
7. Rate limits apply per user and per address.
8. Within v1, changes are additive. A queued entry from a supported old version is still accepted. An unsupported app version is told to update and keeps its queue.

## Alternatives considered
- **GraphQL:** harder to secure and limit for this need.
- **Keys expiring after a day:** a phone offline longer could record twice.

## Consequences
- Contract changes need regenerated clients in the same pull request.

## Enforcement
| Rule | Check |
|---|---|
| Duplicate submission records once, including concurrently | Integration test |
| Routes match the OpenAPI file | Contract test |

## Open decisions
None.

## Status of the work
Not built.
