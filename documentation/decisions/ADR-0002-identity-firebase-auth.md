# ADR-0002: Firebase Authentication as the identity provider

- **Status:** Accepted (2026-11-30, owner, Gate 2)
- **Plan / module:** Phase 0 foundation, Phase 1 sign-in
- **Builds on:** ADR-0001
- **Origin:** Decided by the owner

## Context
Staff sign in by SMS one-time code. Checked 2026-11-28: the [privacy page](https://firebase.google.com/support/privacy) says Authentication runs only from US data centres; [pricing](https://firebase.google.com/pricing) and [limits](https://firebase.google.com/docs/auth/limits) say SMS needs the Blaze plan, is billed per message and has sending limits. The India rate and SMS registration rules are unverified. The owner accepted US processing for staff sign-in data only. A Firebase project exists without billing.

## Decision
1. Firebase Authentication is used only to prove who a staff member is. No other Firebase data product stores application records.
2. The API verifies every ID token on the server with the Firebase Admin SDK.
3. Roles and memberships live in PostgreSQL, not in token claims, and are read on every request, so removing a member takes effect at the next request.
4. A president invites by phone number. The first verified sign-in binds the membership to the Firebase user ID.
5. No passwords are stored by us. Households and the public have no accounts.
6. Development and tests use fake codes or an emulator. A production build rejects test tokens.
7. After sign-in, the app unlocks offline with the screen lock or an app PIN. This grants no server access.
8. Sensitive actions (role changes, report publication, approvals) check that the token has not been revoked.

## Alternatives considered
- **Own OTP with an Indian SMS provider:** keeps sign-in data in India, but we would build and secure OTP ourselves.
- **Passwords:** harder for the users, and a secret we would hold.

## Consequences
- Owner enables Blaze billing and sets a budget alert and an SMS region limit before the pilot (availability of these controls unverified).
- SMS sign-in depends on a phone number: SIM swap and recycled numbers are risks. A president can revoke a member; the platform admin can rebind the president, with audit.
- The US processing exception needs the lawyer's review.

## Enforcement
| Rule | Check |
|---|---|
| Every non-public route requires a verified token | Route test that enumerates all routes |
| Test tokens rejected in production mode | Test |
| No Firebase database or storage SDK in the repo | Drift rule `banned-dependency` (by package name in manifests; in `pnpm-lock.yaml` only direct dependencies under `importers:` count, so transitive internals of `firebase-admin` such as `@firebase/database` are accepted) and project rule `firestore-import` (by import of the Firestore, Realtime Database, Storage and Analytics entry points). Web sign-in uses `@firebase/app` and `@firebase/auth` directly. |

## Open decisions
- Flagged 2026-12-15, not decided: item 7 says the app unlocks offline after sign-in, but staff-web keeps the Firebase session for the browser tab only (`browserSessionPersistence`), so closing the app needs a new SMS code and a cold start with no internet cannot sign in. Whether to persist the Firebase session on the phone is the owner's decision (see [ADR-0023](ADR-0023-masjid-registration-invitations.md)). This note does not change the decision.

## Status of the work
Not built.

## Amendment (2026-12-10): proof-of-concept sign-in ([ADR-0020](ADR-0020-staff-web-first.md))
During M1–M4 on the owner's machine, staff sign in with test codes via the local Firebase emulator (no real SMS). For the M5 online test copy, the site sits behind an extra password and uses test numbers without real SMS (Firebase support unverified). Screen-lock unlock (item 7) waits for Flutter; `apps/staff-web` uses an app PIN only.
