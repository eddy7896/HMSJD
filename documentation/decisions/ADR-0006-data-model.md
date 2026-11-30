# ADR-0006: Data model with an append-only ledger

- **Status:** Accepted (2026-11-30, owner, Gate 2)
- **Plan / module:** Phase 0 foundation
- **Builds on:** ADR-0001
- **Origin:** Decided by the owner (no edit or delete, audit); model proposed by the assistant

## Context
Wrong, missing or duplicated money records are the biggest fear. Corrections must stay visible.

## Decision
1. Records that move money are ledger entries. The API's database role cannot update or delete them, and a database trigger also refuses it.
2. A balance is calculated from the opening balance and ledger entries. A stored running total, if added, is rebuildable and checked against the entries.
3. Writes that change a fund balance lock that fund within the transaction.
4. A correction is a reversal linked to the original, plus a new entry. An entry can be reversed once.
5. Identifiers are UUIDs; offline records get them on the phone. Receipt numbers are assigned by the server.
6. Every change writes an audit row in the same transaction. Audit rows are append-only and hold no beneficiary names.
7. Households and members are edited with a version number, and are deactivated, not deleted. Erasure follows ADR-0011.
8. Schema changes are forward-only SQL migrations.

```mermaid
erDiagram
  INSTITUTION ||--o{ MEMBERSHIP : has
  APP_USER ||--o{ MEMBERSHIP : holds
  INSTITUTION ||--o{ HOUSEHOLD : has
  INSTITUTION ||--o{ FUND : has
  FUND ||--o{ LEDGER_ENTRY : groups
  HOUSEHOLD ||--o{ LEDGER_ENTRY : pays
  CASH_COUNT ||--o{ LEDGER_ENTRY : posts
  CASH_COUNT ||--|{ DENOMINATION_LINE : counts
  CASH_COUNT ||--|{ WITNESS : signed_by
  VOUCHER ||--o{ APPROVAL : receives
  VOUCHER ||--|{ ATTACHMENT : proves
  VOUCHER ||--o{ LEDGER_ENTRY : posts
  VOUCHER }o--o| BENEFICIARY : pays
  INSTITUTION ||--o{ PUBLISHED_REPORT : publishes
  INSTITUTION ||--o{ AUDIT_EVENT : records
```

## Alternatives considered
- **Editable rows with history:** one wrong update loses the truth.
- **Full double-entry accounting:** more than the first release needs; full accounting is out of scope.

## Consequences
- Mistakes stay on record, with their reversals.
- Someone with full server access can still alter the database. Off-server backups help detect it but do not prevent it.

## Enforcement
| Rule | Check |
|---|---|
| Update and delete on ledger and audit rows fail | Database test |
| Concurrent spending cannot overdraw a fund | Concurrency test |
| Every write route writes an audit row | Route test |

## Open decisions
None.

## Status of the work
Not built.
