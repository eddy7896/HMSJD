# ADR-0007: Money, funds, approvals and time

- **Status:** Accepted (2026-11-30, owner, Gate 2)
- **Plan / module:** Phases 1 to 3
- **Builds on:** ADR-0003, ADR-0006
- **Origin:** Decided by the owner (items 1 to 6, 10 to 13); items 7 to 9 proposed by the assistant and approved at Gate 2

## Context
Funds must never be silently merged. Spending may happen offline before the server can check it. The brief does not yet say when a voucher changes a fund balance.

## Decision
1. Money is INR in integer paise in storage, API and app. No floating point.
2. Every ledger entry has exactly one fund. Zakat, Sadaqat, Fitr and Imdad are separate restricted funds with no transfers out.
3. A transfer between unrestricted funds needs two approvals, never from its creator, and appears in reports.
4. A write that would make a fund negative is refused. A synced offline payment that already happened is kept, flagged and sent for committee review.
5. A voucher needs a bill photo. Nobody approves their own. Above the mosque's threshold (default ₹5,000), two other authorised people approve.
6. A cash count lists denominations; its total is derived. The recorder and two witnesses are three different people. A witness without an account gives a name and on-screen signature.
7. Times are stored in UTC. The business date uses `Asia/Kolkata` and is kept separate from the time of sync. Reporting uses calendar months; the year runs April to March.
8. A published report is a frozen snapshot. A later entry dated in that month leads to a new, marked revision that needs approval; old versions are kept.
9. An approval applies to one exact version of a voucher. Any change cancels earlier approvals.
10. A voucher recorded as paid reduces its fund balance at once and shows "awaiting approval". One not yet paid reduces it when marked paid. A rejected paid voucher stays in the ledger, flagged, until money returned is recorded. A month cannot be published while a voucher in it awaits approval.
11. A voucher at or below the threshold needs one approval from an authorised person other than its creator.
12. A household can be given a shareable *chanda* receipt. Its receipt number is added after sync. Public receipt search is not provided.
13. Hijri dates are shown beside standard dates. Accounts use standard dates. The Hijri calculation method and day adjustment are not yet chosen.

## Alternatives considered
- **Late entries moved into the current month:** monthly totals would not match the dates on bills.

## Consequences
- Same-phone witness signatures prove less than separate logins.
- Distinct witness names cannot be fully verified for people without accounts.

## Enforcement
| Rule | Check |
|---|---|
| No floating point for money | Drift rule and tests |
| Restricted fund cannot transfer out | Database and API test |
| Self-approval and repeat approval refused | API test |

## Open decisions
OD-7.1 to OD-7.4 answered by the owner on 2026-11-30: option A each (items 10 to 13).

OD-7.5 answered by the owner on 2026-11-30: option A (amendment below).

| ID | Question | Options (as asked) | Recommended |
|---|---|---|---|
| OD-7.5 | Which funds exist, and which may never transfer money out? The welfare funds are decided; capital and property income are not | A: fixed set: General and Property income unrestricted; Capital, Zakat, Sadaqat, Fitr, Imdad with no transfers out. B: Capital also unrestricted. C: each mosque defines funds | A. Religious and legal treatment unverified. Needed before Phase 1 |

## Status of the work
Not built.

## Amendment (2026-11-30): funds, corrections and set-up rules
Decided by the owner at Gate 3.

1. The fund list is fixed: General, Property income, Capital, Zakat, Sadaqat, Fitr, Imdad. Only General and Property income may transfer money out, and only to each other (decision 3). The others never transfer out; they can pay eligible expenses by voucher. Religious and legal treatment is unverified.
2. The treasurer makes corrections. Reversing a cash count, an approved voucher or a transfer takes effect only after the president approves it, which needs a connection. Other corrections need no approval.
3. The treasurer enters opening balances and the president approves them. They are not edited afterwards.
4. The president can change the voucher threshold. The change is audited and does not affect existing vouchers.
5. A monthly report shows money in and out by category and each fund's closing balance. A rejected paid voucher counts as spending until returned money is recorded.
6. A mosque has a default monthly *chanda*; a household pledge may differ.
7. Linking a voucher to a project comes after the first release.

Enforcement: E-FIN (items 1 to 3), E-VCH (item 4), E-REP (item 5), E-HH (item 6), scope review (item 7).


## Amendment (2026-12-01): currency code in the API
Decided by the owner (code rules question CR-3, over the assistant's recommendation of no currency field).

Every money amount sent through the API carries the currency code `INR` beside its integer paise. INR is still the only currency. Whether the database also stores the code is not decided here.

Enforcement: E-FIN and E-API, added with the contract (task P0-6) and the money type (task P0-9).
