# Module: Offline and sync

Purpose: the plan for offline and sync.
Status: built in staff-web (2026-12-15): an encrypted offline queue with idempotency keys, send-now with retry, a needs-attention state, and a service worker (`apps/staff-web/public/sw.js`, no library) that keeps the app itself on the phone so it opens with no connection; it never touches `/api` or other addresses. The service worker is registered only in the built app. Checked in Chrome against the built app (offline reload works); not checked on a real phone or on iOS. The icons are placeholders made from the draft logo mark; the owner's trademark check is still open.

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
