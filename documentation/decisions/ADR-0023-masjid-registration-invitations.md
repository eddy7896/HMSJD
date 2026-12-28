# ADR-0023: Masjid registration, invitations and manual verification

- **Status:** Proposed (owner approved the design on 2026-12-15; this ADR is accepted only on the owner's word)
- **Plan / module:** Phase 1 sign-in, members
- **Builds on:** [ADR-0002](ADR-0002-identity-firebase-auth.md), [ADR-0003](ADR-0003-authorization-matrix.md), [ADR-0001](ADR-0001-tenancy-isolation.md)
- **Origin:** Decided by the owner (design: `docs/superpowers/specs/2026-12-15-signin-registration-design.md`)

## Context
ADR-0002 says a president invites members by phone number and the first verified sign-in claims the invite. It does not say how a new masjid and its first president come to exist, how invites reach people, or how the public page is protected from a fake masjid. Today only seed scripts create a masjid. The owner created a Firebase project with phone sign-in.

## Decision
1. **Sign-in is by phone code only.** Google (Gmail) and every other Firebase sign-in method stay off, because an invite is claimed by a verified phone number. Firestore and any other Firebase data product stay off or locked to deny-all (rule 12).
2. **A signed-in person with a verified phone and no membership can register a masjid.** The masjid is created in the state `pending` and the person becomes its president. One masjid per phone number for now. The action is audited.
3. **The president sets each member's role (treasurer, vice president, committee) and voucher-approval right in the invite**, and can change or cancel an invite until it is used. The role comes from the invite, never from the invitee.
4. **Invites are delivered by the president's own phone:** the app opens WhatsApp or SMS with a ready message and a link; the president presses send. The server sends no SMS or WhatsApp. The link carries no secret; only the verified phone number claims the invite.
5. **Masjid states are `pending`, `verified`, `rejected`.** A pending masjid uses every staff feature, but publishing the public page is refused and the public page shows "not published" until the owner marks it `verified`.
6. **Verification is manual.** The president uploads proof documents (images, stored and protected like bill photos, ADR-0021, never in public output). The owner (platform owner identity, allow-listed outside the database) views them and verifies or rejects with a reason, through an owner-only API and a command-line tool first. The president sees the status on Home.
7. **The server verifies real Firebase ID tokens** with the Firebase Admin SDK, configured only by environment values; production rejects test tokens (as ADR-0002 already requires). Development and tests use the Firebase emulator or test tokens.

8. **A new role, vice president (owner decision, 2026-12-15).** It holds the president's approval rights (vouchers, transfers, corrections, opening balances, approve and publish reports) with the read rights needed to approve, and cannot manage members, change settings or record money. One president and up to two vice presidents per masjid. This amends [ADR-0003](ADR-0003-authorization-matrix.md) and the SSOT rules F-4, F-10 and R-3; the matrix table, the permissions package and those rules change in the same pull request as the code, so the documents and the code never disagree.

## Alternatives considered
- **Server sends invites by SMS or WhatsApp:** smoother but needs a paid vendor, Meta template approval and another holder of phone numbers; touches the data-in-India rule.
- **Owner creates every masjid by hand:** safest but does not match the flow the owner wants and does not scale.
- **Allow Google sign-in too:** a second way in, and an account with no phone number cannot claim an invite.

## Consequences
- A fake masjid can register and use staff features in isolation, but cannot appear publicly until verified.
- Verification documents are personal data: access is limited to the owner and that masjid's president; retention is set by the lawyer's review; until then only made-up documents are used (rule 10).
- Real Firebase use needs the owner's billing (Blaze), a budget alert and an SMS region limit; US processing of sign-in data stays the accepted ADR-0002 exception.
- The president sends invites by hand; a later change can automate it.
- Replacing a president or moving ownership is not covered here.

## Enforcement
| Rule | Check |
|---|---|
| Register creates a pending masjid and a president; a second masjid per phone is refused | API test |
| A member of one masjid cannot read or change another (E-TEN) | Isolation test on every new route |
| An invite gives exactly the role it names; used or cancelled invites cannot be claimed | API test |
| Publishing is refused while pending and allowed once verified; the public page hides a pending masjid | API test |
| Verification documents never appear in public output (E-REP) | Test |
| Only the owner identity can verify or reject | Permission test |
| Test tokens are rejected in production | Existing test |
| No Firestore or other banned Firebase product in the repository | Drift rule |

## Open decisions
- Which proof documents to request and how long to keep them (lawyer's review).
- Which sign-in identity is the platform owner.
- Real Firebase project connection (billing, budget alert, SMS region limit): the owner's step.

## Status of the work
Design approved 2026-12-15. Built and merged or open (all local only):
- Phase A (API), PR #59 merged: vice president role, pending masjid registration, invite edit and cancel, publish and public page wait for verification, verification documents, the owner's decision through routes and `npm run verify:masjid`, migrations 0010 to 0014.
- Phase B, PR #61 merged: the API verifies real Firebase ID tokens with the Admin SDK, configured by environment values; production refuses test tokens and the emulator. PR #60 narrowed the banned-dependency rule to Firebase data products so sign-in packages are allowed.
- Phase C, PR #62 open: staff-web phone-code sign-in, Register screen, Verification card, president-only Members tab with WhatsApp and SMS invites.
- Phase D (this change): the `google-signin` project rule (no `GoogleAuthProvider`, `signInWithPopup` or `signInWithRedirect` calls, no `google_sign_in` package) beside `firestore-import`, and the documents and Project Hub data.

What remains (none of it done here, all unverified): the owner's acceptance of this ADR (it stays Proposed); connecting a real Firebase project and the console settings in the runbook; a pass against the Firebase emulator and in Chrome; trials on a real phone; the owner's decision on tab-only against persistent Firebase sign-in (ADR-0002 item 7); the lawyer's review of verification documents.
