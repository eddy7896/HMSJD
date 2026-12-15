# Module: Reports and public page

Purpose: the plan for reports and public page.
Status: report preview, approve-and-publish with revisions, and the public snapshot route are built in the API; the staff-web Report tab loads real totals, prints A4, and lets the president publish (2026-12-15). The server itself blocks publishing while a voucher of that month or a correction awaits a decision (R-3). The staff-web Report tab shows the public link of a published month with a QR code that has the mosque logo in the middle (2026-12-15; library `qrcode-generator` 2.0.4, MIT, no dependencies, exact version; `jsqr` 1.4.0 is a test-only dependency that proves the code scans with the logo on it). The public page marks a revised report and shows the date. Public output shows Zakat, Sadaqat, Fitr and Imdad as one combined "Welfare funds" line (R-6, ADR-0011; the staff preview and the stored snapshot keep them apart); a setting for the president to confirm separate lines is not built. Not done for P3-3: a slow-connection measurement, and the owner's trademark check of the logo.

## What the owner asked for
Print an A4 summary and publish approved monthly totals.

## Rules that bind it
ADR-0007, ADR-0009, ADR-0011; G10

## Workflow
Build report; president approves; publish frozen snapshot; print; late entries create revisions. SSOT R-1 to R-7.

## Data
Published reports

## Screens
Report preview, approval, public month page

## Tasks
P3-1, P3-2, P3-3

## Evals to write first
E-REP, E-I18N, E-RTL

## Not in scope
Project cards, receipt search, upper-tier reports

## Dependencies
Vouchers; Nastaliq spike

## Open decisions
None
