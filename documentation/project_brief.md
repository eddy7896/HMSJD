# Project Brief: Hamari Masjid
Status: confirmed by the owner on 2026-11-28 (Gate 1)

## One-paragraph summary
Hamari Masjid (ہماری مسجد, a working name) helps a mosque move from paper registers to separate fund accounts that work offline. Congregants see approved monthly summaries. Cluster, district, state and national oversight come later. There is no pilot mosque or existing system yet.

## Users and surfaces
| Kind of user | Signs in with | Device | Offline? | Surface |
|---|---|---|---|---|
| Treasurer | SMS one-time code | Android phone | Records offline | Staff app |
| President | SMS one-time code | Android phone | Reads saved data; approvals need a connection | Staff app |
| Committee member | SMS one-time code | Android phone | As president, within permissions | Staff app |
| Public | None | Browser | No | Public page |
| Platform admin (the owner) | Set at Gate 2 | Set at Gate 2 | No | Setup tool |

## Apps, services and packages (proposed, tested at Gate 2)
| Name | Kind | Purpose | Used by |
|---|---|---|---|
| Staff app | Installable web app (PWA) first ([ADR-0020](decisions/ADR-0020-staff-web-first.md)); Flutter, Android later | Daily mosque work, offline storage | Staff |
| API | TypeScript, Fastify, one modular app | The only route to data | Staff app, public page |
| Database | PostgreSQL | All records, separated by mosque | API |
| Bill photo storage | Private object storage | Bill photos, backed up | API |
| Public page | Next.js | Approved monthly summaries | Public |

One repository.

## First release
- Households by lane and monthly *chanda*.
- Jummah and *golak* cash counts by denomination.
- Separate funds, opening balances, expense vouchers with bill photos.
- Approvals, printable A4 summary, public monthly page.

## Data and rules
- **Money:** INR stored as integer paise. Saved entries are never edited or deleted; a correction is a reversal plus a new entry, both with reasons.
- **Funds:** every entry has one fund. Zakat, Sadaqat, Fitr and Imdad have separate balances with no transfers out. Money leaves them only by a voucher to a beneficiary or eligible purpose. Transfers between unrestricted funds need two approvals and show in reports.
- **Negative balances:** blocked. If offline spending causes one at sync, the record is kept, flagged and sent for committee review.
- **Vouchers:** mandatory bill photo. Nobody approves their own voucher. Above the mosque's threshold (default ₹5,000), two other authorised people approve, so a mosque needs at least three.
- **Cash counts:** a recorder and two witnesses, three different people. Witnesses may have no account and may sign on the same phone, including offline.
- **Walls:** no access across mosques. Treasurer: manages households, records money, creates vouchers. President: sees everything in the mosque, approves vouchers and reports, manages members. Committee member: sees the ledger, approves if granted, sees no household payment history or beneficiary names. Only treasurer and president see beneficiary names. Platform admin: sets up mosques, no routine access to donor or beneficiary details. Public: approved monthly reports only.
- **Audit:** every change records who, when, what and on whose behalf. Views of beneficiary details are logged.
- **Gateway:** clients never access the database. The API checks identity, permissions and input, limits request rates and makes financial writes and sync batches idempotent.

## Sensitive data, jurisdictions, regulators (all legal points unverified)
- India only, Jammu & Kashmir first. Data and backups stay in India, **except staff sign-in data, which Firebase Authentication processes in the US** (checked 2026-11-28, [Firebase privacy page](https://firebase.google.com/support/privacy)).
- Household record: head of family, lane, house or landmark, optional phone, pledge, welfare flag. No Aadhaar or other ID numbers. Minimal beneficiary data.
- Public reports show totals only, with no names; identifying welfare detail is hidden or combined. Public receipt search is postponed.
- The owner has a lawyer. Review of privacy, Waqf, tax and later payment points is required before real data is used. Unverified until then.

## Money
INR only. No online payments, tips or fees in the first release.

## Offline and reliability
- Capacity: 10 mosques, 1,000 households each, about 100 staff.
- Encrypted backups at least hourly to separate storage in India; monthly restore test; lose at most 1 hour of server data; restore within 1 day.
- The app keeps recording during server outages. Unsynced entries can be lost with the phone.
- Retries never record twice. Separate money entries are both kept and likely duplicates flagged. A person resolves clashing household edits. Rejected entries stay visible with a reason. Each entry shows waiting, synced or needs attention.
- Approvals, role changes and report publication need a connection. After sign-in, offline unlock uses the screen lock or an app PIN.

## Integrations
- Chosen: Firebase Authentication for SMS sign-in. The project exists without billing; development uses fake codes.
- None in the first release: payments, maps, government systems, OCR.

## Hosting, team and standards
- Docker containers on the owner's Hostinger VPS in Mumbai (owner statement).
- GitHub `eddy7896/HMSJD`, **public** (changed by the owner on 2026-11-30, see ADR-0013), on the Free plan. Branches and pull requests always.
- Project Hub: private claude.ai page, owner-only view and edit.
- The owner has the final say and builds alone with AI help. No deadline. Skill levels not recorded.
- Working preferences: solo, checkpoints, minimal.

## Quality bar
- Android 8 or newer, including low-cost phones. Large controls, readable text, screen reader support, meaning never by colour alone.
- English and Urdu, chosen by each user, right to left, Urdu in Nastaliq including print.
- Public page works well on mobile networks.
- The owner will write a brand guide in Claude Design.

## Out of scope for now
Online payments and tips, OCR, QR self-registration, project cards, auctions and leases, levels above one mosque, payroll, full accounting or tax filing, government exports, non-cash donations, other faiths or custom branding, iPhone app; Flutter Android app is deferred until after the staff web proof of concept ([ADR-0020](decisions/ADR-0020-staff-web-first.md)).

## Biggest fears (first guardrails)
1. Wrong, missing or duplicated money records destroy a mosque's trust.
2. Donor or beneficiary identities are exposed.

## Decided by the assistant (owner may change)
| Decision | Why |
|---|---|
| Each fund has an opening balance, never edited afterwards | A mosque moving from paper does not start at zero |
| "Force of habit" means always using branches and pull requests | Discipline while working alone |
| Technical choices are explained as they come | Skill levels are not recorded |

## Open questions for the owner
Answered on 2026-11-30 at Gate 2.

| # | Question | Answer | Recorded in |
|---|---|---|---|
| 1 | Approval at or below the threshold? | One authorised person other than the creator | ADR-0007 |
| 2 | *Chanda* receipts for households? | Yes, shareable | ADR-0007 |
| 3 | Hijri dates? | Shown beside standard dates | ADR-0007 |
