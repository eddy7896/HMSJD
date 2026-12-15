# Module: Households and chanda

Purpose: the plan for households and chanda.
Status: built in the API and staff-web (2026-12-15): households entered offline by lane, chanda recorded against a household picked from a list (the list comes from the server and the last copy is kept on the phone, encrypted with the app PIN like the queue), shareable receipt with the server's number after sync. A household added offline shows in the picker after the next send. Not built: the web page itself still needs a service worker before it opens with no connection at all.

## What the owner asked for
Digitise households by lane and record monthly contributions.

## Rules that bind it
ADR-0007, ADR-0008, ADR-0011; G4, G8, G9

## Workflow
Treasurer adds households by lane; records payments, offline if needed; shares a receipt. SSOT H-1 to H-6.

## Data
Households, ledger entries, receipts

## Screens
Lane list, household, record payment, receipt

## Tasks
P1-2a, P1-2b, P1-3b, P1-3c

## Evals to write first
E-HH, E-SYNC, E-PRIV

## Not in scope
QR self-registration, OCR, online payment, reminders

## Dependencies
Funds module

## Open decisions
None. Hijri method decided: Umm al-Qura with a one-day setting ([ADR-0021](../decisions/ADR-0021-bill-photo-access.md)).
