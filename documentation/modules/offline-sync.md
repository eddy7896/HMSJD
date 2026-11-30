# Module: Offline and sync

Purpose: the plan for offline and sync.
Status: plan, nothing built (2026-11-30).

## What the owner asked for
Record without a connection and never lose or double an entry.

## Rules that bind it
ADR-0005, ADR-0008; G9

## Workflow
Save, queue, send in batches, show state, handle rejection and conflicts. SSOT S-1 to S-4.

## Data
Local queue, idempotency keys

## Screens
Sync status, needs-attention list

## Tasks
P0-8, P1-2b, P1-3b

## Evals to write first
E-SYNC

## Not in scope
Third-party sync services, offline approvals

## Dependencies
Encrypted storage spike

## Open decisions
None
