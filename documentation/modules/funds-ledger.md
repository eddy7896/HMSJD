# Module: Funds and ledger

Purpose: the plan for funds and ledger.
Status: funds, opening balances, ledger and reversal server merged (PR #13); transfers server in PR #15, transfer list in branch feat/api/p2-5-list-transfers; transfer screens in branch feat/staff-web/p2-5-transfer-screens (2026-12-11). Transfers now follow ADR-0007 exactly: money moves only between General and Property income (a restricted fund neither sends nor receives it); two different approvers; refused if it would overdraw the source; shown in the monthly report as out of one fund and into the other (2026-12-15). Funds tab (balances, ledger, reversal, opening balance, president approvals) built in staff-web (2026-12-15). F-4 and F-10 built in the API (2026-12-15): opening balances and reversals of cash counts, vouchers and transfers are proposed by the treasurer and applied only when the president approves (`/api/v1/ledger/corrections`); a chanda reversal needs no approval.

## What the owner asked for
Keep funds separate and corrections visible.

## Rules that bind it
ADR-0006, ADR-0007; G6, G7

## Workflow
Opening balances; entries post to one fund; correction by reversal; transfers with two approvals. SSOT F-1 to F-10.

## Data
Funds, ledger entries, audit events

## Screens
Balances, ledger, correction, transfer

## Tasks
P1-3a, P2-5

## Evals to write first
E-FIN, E-AUD

## Not in scope
Full double-entry accounting, tax filing

## Dependencies
Sign-in and members

## Open decisions
None
