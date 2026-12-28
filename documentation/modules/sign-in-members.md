# Module: Sign-in and members

Purpose: the plan for sign-in and members.
Status: built and tested locally (2026-12-15): ADR-0023 Phases A (API), B (Firebase token verifier) and C (staff-web screens). ADR-0023 is still Proposed; the real Firebase project is not connected; the emulator and phone passes are not done (unverified).

## What the owner asked for
Staff sign in by phone code; a person with no masjid can register one; a president manages members and invites them from the president's own phone; the owner verifies masjids by hand.

## Rules that bind it
ADR-0001, ADR-0002, ADR-0003; G1, G2

## Workflow
Sign in by phone code. A waiting invite is claimed by the first verified sign-in and binds the membership; with no invite, the person registers a pending masjid and becomes president. The president uploads proof documents and submits; the platform owner verifies or rejects; publishing and the public page wait for `verified`. The president sets each member's role (treasurer, vice president, committee) and voucher-approval right in the invite and sends it by WhatsApp or SMS from their own phone. Revocation applies at the next request. Flow and who may do what: [system architecture](../system_architecture.md).

## Routes added by ADR-0023 (API)
`POST /api/v1/institutions`; `PATCH` and `DELETE /api/v1/members/invites/:id`; `POST /api/v1/verification/documents`, `GET /api/v1/verification`, `GET /api/v1/verification/documents/:id`, `POST /api/v1/verification/submit`; owner only: `GET /api/v1/platform/verifications`, `GET /api/v1/platform/documents/:id`, `POST /api/v1/platform/institutions/:id/decision`.

## Data
Users, memberships, institutions (with status), invites (pending, used, cancelled), verification documents; migrations 0010 to 0014

## Screens
Sign in (phone code), Register, Verification card, offline unlock (app PIN), Members (president only), sign out. Mosque switch is not built. All built, not yet reviewed on a phone.

## Tasks
P0-9, P1-1 (the sign-in work has no separate task IDs; see ADR-0023)

## Evals to write first
E-AUTH, E-TEN, E-RBAC

## Not in scope
Household or public accounts

## Dependencies
Firebase project (not connected; Phone only, see the runbook); Blaze billing, budget alert and SMS region limit before real sign-in

## Open decisions
- Whether the Firebase session survives closing the app: tab-only today (`browserSessionPersistence`), which means an installed phone app needs an SMS code after every close and cannot sign in offline (owner decision; see ADR-0002 item 7).
- Real Firebase connection and the emulator and phone passes (owner steps).
- Which proof documents to ask for and how long to keep them (lawyer's review).
- Per-person app PINs (one device PIN today).
