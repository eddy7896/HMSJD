# Sign-in, masjid registration and invitations: design

Status: approved by the owner on 2026-12-15. Amends [ADR-0002](../../../documentation/decisions/ADR-0002-identity-firebase-auth.md); an ADR-0023 (Proposed) records it once approved.

## Intent
A president can register their own masjid, set up the committee and staff before they join, and invite them by WhatsApp or SMS. The masjid's public page stays off until the owner has verified the masjid. Staff everywhere sign in with a phone code; nobody has a password.

## Goals
- A new person signs in with a phone code, taps "Register your masjid", enters the name and town and becomes its president.
- The president adds members ahead of time with a phone number, a role (treasurer, vice president, committee) and whether committee members approve vouchers. A masjid has one president and up to two vice presidents. The president can change or cancel an invite until it is used.
- The app opens WhatsApp or SMS on the president's own phone with a ready message and a link. The president presses send. The invitee signs in with that same number and is joined with the role already set.
- A masjid starts as **pending**. Money entries, vouchers and reports work as normal; **publishing the public page is blocked until the owner marks the masjid verified**.
- Verification is manual: the president submits proof documents (for example the registration certificate and the president's ID); the owner reviews them and verifies or rejects with a reason.
- The staff app has a real sign-in screen (number, then code), a Members screen for the president, and a Register screen; the dev sign-in stays for development only.
- The server verifies real Firebase ID tokens.

## Vice president (owner decision, 2026-12-15)
A new role `vice_president`, for when the president is away. It holds the president's **approval** rights (approve vouchers and transfers, approve corrections and opening balances, approve and publish reports) and the read rights needed to approve (ledger, beneficiary names, household payment history, households read-only). It **cannot** invite or remove members, change settings, or record money. Only the president manages members and settings. The maker-checker rules stay: nobody approves their own voucher or transfer, and a vice president counts as one approver in the two-approval rule. Up to two vice presidents per masjid; the president invites them like any member. Amends ADR-0003, SSOT F-4, F-10, R-3.

## Non-goals
- Open registration without verification of the public page; passwords; accounts for households or the public.
- The server sending SMS or WhatsApp by itself (no WhatsApp Business account, no SMS vendor).
- Several masjids per person, ownership transfer, president replacement (a later task; ADR-0002 already says the owner rebinds with audit).
- Real documents or real people's data in the repository before the lawyer's review (rule 10).

## Anti-goals (would be a failure even if it works)
- A person seeing or changing another masjid's data (rule 2).
- An invite that gives more than the role the president chose, or that anyone but the invited number can claim.
- A fake masjid appearing on the public page.
- A revoked member keeping access (roles are read on every request).

## Constraints
- ADR-0002: Firebase only proves identity; roles live in PostgreSQL; test tokens rejected in production; data stays in India except Firebase sign-in data.
- ADR-0003 authorization matrix (only the president manages members); every change is audited; deny by default.
- Verification documents are personal data: stored like bill photos (ADR-0021 style access, never in public output), shown only to the owner and the president, deleted rule to be set by the lawyer's review. Until then only made-up documents are used.
- Real Firebase needs the owner's project, Blaze billing, a budget alert and an SMS region limit. Until then everything is built and tested against the Firebase emulator or test tokens; connecting the real project is an owner step.

## Approaches considered
1. **A. Self-register, then invite from the president's phone (chosen by the owner).** No vendor, no cost, trusted sender. The president sends each message by hand.
2. B. Server sends invites automatically. Smoother, but needs a paid vendor and Meta template approval, adds an outside holder of phone numbers; not chosen.
3. C. Owner creates every masjid by hand. Safest, but not the flow the owner described and does not scale; not chosen.

## The design
**Masjid states:** `pending` (default after registration), `verified`, `rejected`. Only `verified` may publish to the public page; the API refuses publishing otherwise with a clear code, and the public page returns "not published" for a pending masjid. Staff features are unaffected.

**Register:** `POST /api/v1/institutions` for a signed-in person with a verified phone who has no membership: creates the masjid (pending) and a president membership; audited. One masjid per phone number for now.

**Invites (exist, extended):** create with phone, role, approves-vouchers; list; edit role before use; cancel. Claiming stays "first verified sign-in with that number" (already built). Role and approval flag come from the invite, not from the invitee.

**Invite message:** the app builds a message in English or Urdu with the masjid's name and a link to the staff app, and opens `https://wa.me/<number>?text=...` or `sms:<number>?body=...`. The link carries no secret; joining depends on the verified phone number.

**Verification:** the president uploads documents (JPEG, PNG, WebP or PDF, same size and type rules as bill photos) and submits for review. The owner uses a small platform-admin surface (an API behind an allow-list of owner identities plus a command-line tool for now; a screen later) to view documents, verify or reject with a reason. Status shows on the president's Home ("Verification pending", "Verified", "Rejected: reason, resubmit").

**Sign-in screen (staff-web):** number, then code, with resend and clear errors in English and Urdu; after sign-in: no membership shows "Register your masjid" or "Ask your president to invite you"; one membership goes to the PIN unlock as today.

**Server:** a Firebase Admin token verifier behind the existing `TokenVerifier` hook, configured only by environment values (no keys in the repo); production rejects test tokens (already tested).

## Left to the builder
Table and migration shapes, error codes, exact screen layouts (within the design system), emulator wiring, test layout, the platform-admin allow-list mechanism, copy for the messages (to be reviewed in Urdu by a native reader).

## Tests to write first
Register creates pending masjid and president; second masjid per phone refused; member of masjid A cannot touch masjid B; invite edit/cancel before use, none after; claim gives exactly the invited role; revoked member refused on the next request; publish refused while pending and allowed once verified; public page hides a pending masjid; documents never in public output; production rejects test tokens; owner-only verify route refuses everyone else.

## Open for the owner (not blocking the first build)
Firebase project and billing; who the platform owner identity is; which proof documents to ask for; how long documents are kept (lawyer's review).
