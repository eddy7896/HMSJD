# Module: Vouchers and approvals

Purpose: the plan for vouchers and approvals.
Status: server in PR #15; bill photo storage, upload and access in PR #28; photo capture, encrypted phone storage and upload on send in branch feat/staff-web/p2-3-bill-photo-capture; voucher screens in PR #25 (2026-12-11). Not merged. Real private object storage (AWS S3 Mumbai, ADR-0015) is chosen in P4-1.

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
Storage access method (task P2-3)
