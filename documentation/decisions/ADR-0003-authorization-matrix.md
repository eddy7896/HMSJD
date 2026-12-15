# ADR-0003: Authorization by a role matrix, denied by default

- **Status:** Accepted (2026-11-30, owner, Gate 2)
- **Plan / module:** Phase 0 foundation
- **Builds on:** ADR-0001, ADR-0002
- **Origin:** Decided by the owner (roles and walls); mechanism proposed by the assistant

## Context
Roles are treasurer, president, committee member, platform admin and public. Committee members must not see household payment history or beneficiary names.

## Decision
1. One permission matrix in `packages/permissions` is the only source of role rights. Anything not listed is denied.

| Right | Treasurer | President | Committee | Platform admin | Public |
|---|---|---|---|---|---|
| Manage households | Yes | Read | No | No | No |
| Household payment history | Yes | Yes | No | No | No |
| Record money, create vouchers | Yes | No | No | No | No |
| See ledger | Yes | Yes | Yes, payer and beneficiary identity removed | No | No |
| Beneficiary names | Yes | Yes | No | No | No |
| Approve vouchers (never own) | No | Yes | If granted | No | No |
| Approve and publish reports | No | Yes | No | No | No |
| Manage members | No | Yes | No | No | No |
| Change mosque settings (voucher approval threshold, Hijri day adjustment; SSOT V-4, ADR-0007) | No | Yes | No | No | No |
| Approve corrections and opening balances (SSOT F-4, F-10; ADR-0007) | No | Yes | No | No | No |
| Set up a mosque, first president | No | No | No | Yes | No |
| Read published reports | Yes | Yes | Yes | Yes | Yes |

2. The server removes restricted fields from responses and sync data. Hiding something in the app is not a control.
3. Data a role may not see is never stored on that role's phone, and bill photos follow the same rules as names.
4. Because the matrix gives the treasurer no approval right and nobody approves their own voucher, two other approvals need two of: the president and committee members with the approval right. Until a mosque has those two, its vouchers above the threshold cannot be fully approved.
5. The platform admin uses a command-line tool; every action is audited.
6. Losing a role removes access and wipes that mosque's cached data at the next connection. An offline phone keeps its cache until then.
7. Welfare vouchers are approved by the president and, when two approvals are needed, a committee member with the approval right, who sees amount, fund and purpose only: no name and no bill photo. For that approver the purpose comes from a fixed list, not free text. (Owner, 2026-11-30; the fixed list is proposed by the assistant.)

## Alternatives considered
- **Per-user custom permissions:** hard to test and explain.
- **Role checks written in each route:** they drift apart.

## Consequences
- A committee member approves a welfare voucher without seeing who it pays or the bill, so that approval checks amount, fund and purpose only.
- The platform admin controls the server and could technically read the database. This is a trust limit, not removed by this matrix.

## Enforcement
| Rule | Check |
|---|---|
| Every role and route pair matches the matrix | Generated test |
| Committee responses contain no restricted field | Response test |

## Open decisions
None. OD-3.1 answered by the owner on 2026-11-30: option A (item 7).

## Status of the work
Not built.
