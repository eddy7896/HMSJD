# ADR-0021: Bill photos are read through the API, and Hijri dates use Umm al-Qura with a one-day setting

- **Status:** Accepted (2026-12-14, owner, by question card)
- **Plan / module:** P2-3 (bill photos), P1-3c (Hijri date); vouchers-approvals, households-chanda
- **Builds on:** ADR-0003, ADR-0015, ADR-0019, ADR-0020
- **Origin:** Both options were proposed by the assistant and chosen by the owner.

## Context
P2-3 needs a recorded way for staff to see a bill photo, and P1-3c needs a recorded Hijri method before receipts show Hijri dates.

## Decision
1. **Bill photo access:** the API streams the photo to the signed-in person after the usual sign-in, mosque and right checks (`read_beneficiary_names`). No link to the storage is ever handed to a client. This holds for the later private object storage chosen in P4-1.
2. **Hijri date:** the browser's Umm al-Qura calendar (`Intl`) gives the date. Each mosque may shift it by one day earlier or later, because local moon sighting can differ. Only the president changes the setting (`manage_settings`); each change is audited.
3. **Same settings place:** the voucher two-approval threshold lives in the same per-mosque settings (default INR 5,000).

## Alternatives considered
- Short-lived signed storage links: faster for large files, but a link can be forwarded and bypasses the permission check.
- Fixed Umm al-Qura with no setting, or a manual Hijri date per entry: the first ignores local sighting; the second adds work at every entry.

## Consequences
- Every photo view passes through the API and is limited by API speed. Acceptable for photos of bills at this scale.
- Receipts and cash counts print the adjusted Hijri date; the Gregorian date is always printed too.

## Enforcement
| Rule | Check |
|---|---|
| Photo reads are permission-checked and mosque-scoped | E-PRIV, E-TEN (API tests) |
| Only the president changes settings | E-RBAC; ADR-0003 matrix row, `evals/spec-checks.mjs` |

## Open decisions
Real private object storage and its recovery from an interrupted upload (P4-1).

## Status of the work
Accepted. Built in the API and staff-web.
