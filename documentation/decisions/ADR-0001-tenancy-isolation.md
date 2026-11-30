# ADR-0001: Tenancy and data isolation by mosque

- **Status:** Accepted (2026-11-30, owner, Gate 2)
- **Plan / module:** Phase 0 foundation
- **Builds on:** none
- **Origin:** Decided by the owner (separation per mosque); mechanism proposed by the assistant

## Context
No mosque may see another's data. Exposed donor or beneficiary identities are the second biggest fear. One user may belong to more than one mosque, so a request must say which one it means; that choice cannot be trusted by itself. Upper tiers come later and must not need a re-keying of data.

## Decision
1. One PostgreSQL database. A mosque is an `institution`. Every tenant-owned row carries a non-null `institution_id`.
2. The API derives the user from the verified token. A client may name an institution; the API accepts it only after finding an active membership for that user in its own database.
3. Every tenant request runs in a transaction that sets the institution with a transaction-local setting.
4. Row-level security is enabled and forced on every tenant table. With no setting, no rows are returned or written.
5. The API's database role does not own the tables, is not a superuser and cannot bypass row-level security. Migrations use a different role.
6. The public endpoint uses its own role that can read only published report snapshots.
7. Foreign keys between tenant tables include `institution_id`.
8. Isolation tests run against a real PostgreSQL, never a mock.
9. `institution` has a nullable `admin_unit_id` reserved for later tiers; nothing reads it now.

## Alternatives considered
- **One database per mosque:** more backups and migrations for one person to run.
- **API filtering only:** one forgotten filter leaks data.

## Consequences
- Two layers must both fail before data crosses mosques.
- Every query path needs the transaction wrapper; setup tooling needs its own audited path.

## Enforcement
| Rule | Check |
|---|---|
| Every tenant table has forced row-level security | Schema test (Gate 4 plan, runs once tables exist) |
| User A cannot read or write mosque B | Integration test per route |
| No query outside the tenant wrapper | Drift rule |

## Open decisions
None.

## Status of the work
Not built.
