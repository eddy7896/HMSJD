# Module: Vouchers and approvals

Purpose: the plan for vouchers and approvals.
Status: server (PR #15), bill photo storage, upload and access (PR #28) and voucher screens (PR #25) merged; photo capture, encrypted phone storage and upload on send merged with this change (2026-12-11). Bill photos are read through the API, never by a storage link ([ADR-0021](../decisions/ADR-0021-bill-photo-access.md)). The two-approval threshold is a per-mosque setting (default INR 5,000, president changes it); a waiting or rejected unpaid voucher can be changed (this cancels earlier approvals); the treasurer records money returned for a rejected paid voucher, which reverses its ledger entry (2026-12-14). Not yet built: reversal approval (F-4) and opening-balance approval (F-10) from P1-3a. An interrupted upload recovers (2026-12-15): the photo reference comes from the mosque and the idempotency key, so a retry after a crash writes the same file and no second one; the same key with a different file is refused; a lost file is put back by the retry; the disk store writes through temp files. Real private object storage (AWS S3 Mumbai, ADR-0015) is chosen in P4-1.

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
