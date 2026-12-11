# Module: Vouchers and approvals

Purpose: the plan for vouchers and approvals.
Status: server (PR #15) and bill photo storage, upload and access (P2-3 server) merged; staff-web voucher entry (offline) and approve/reject screens built, photo capture in the app is a later PR (2026-12-11). Real private object storage (AWS S3 Mumbai, ADR-0015) is chosen in P4-1. Fund transfer screens and a voucher detail view are separate tasks.

## What the owner asked for
Record expenses with bill photos and approvals.

## Rules that bind it
ADR-0003, ADR-0007; G3, G4, G6

## Workflow
Create voucher with photo; mark paid or unpaid; one or two approvals by threshold; rejected paid vouchers flagged. SSOT V-1 to V-8.

## Data
Vouchers, approvals, attachments, beneficiaries

## Screens
New voucher, approval inbox, voucher detail

## Tasks
P2-2, P2-3, P2-4

## Evals to write first
E-VCH, E-FIN, E-PRIV

## Not in scope
Project links, paying through the app

## Dependencies
Funds and ledger; private storage

## Open decisions
None open. Storage access method (task P2-3), proposed 2026-12-11, owner to confirm: the API streams photo bytes itself (`GET /api/v1/bill-photos/:ref`); clients never receive a storage address or a signed link. Reading needs the right to read beneficiary names, upload needs the right to create vouchers, every lookup is scoped to one mosque, and a retry with the same idempotency key returns the same reference. Limit 5 MB, JPEG/PNG/WebP only, type checked from the file's first bytes. The real private store (AWS S3 Mumbai, ADR-0015) is chosen after the AWS check in P4-1.
