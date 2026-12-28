# System architecture

Purpose: the parts of the system, their boundaries and how they are deployed.
Status: design accepted 2026-11-30 (Gate 2). Nothing is built.

## Summary
An Android staff app and a public web page call one API. Only the API reaches PostgreSQL and file storage. Diagrams of the system and the main request are in [ADR-0004](decisions/ADR-0004-stack-and-boundaries.md); the data model is in [ADR-0006](decisions/ADR-0006-data-model.md). All parts below are **planned**.

## Parts
Stack, users and rejected alternatives: the table in [ADR-0004](decisions/ADR-0004-stack-and-boundaries.md).

| Planned path | Part |
|---|---|
| `apps/mobile` | Staff app |
| `apps/api` | API, setup command, PDF reports |
| `apps/public-web` | Public monthly page |
| `packages/contracts` | API description and generated clients |
| `packages/permissions` | Role matrix |

Shared platform: translation files ([ADR-0009](decisions/ADR-0009-languages-direction.md)) and design tokens ([ADR-0010](decisions/ADR-0010-design-foundation.md)). Their location is set in task P0-6.

## Sign-in, registration, invites and verification (ADR-0023; API and staff-web built, Firebase not connected)
Status: built and tested locally (Phases A to C). The real Firebase project is not connected and the emulator and phone passes are not done (unverified). ADR-0023 is still Proposed.

**Sign-in.** Phone code only (Firebase Authentication; Google and every other method stay off, rule 12, project rule `google-signin`). Staff-web uses `@firebase/app` and `@firebase/auth`, keeps the Firebase session for the browser tab only (`browserSessionPersistence`; whether it should persist is an owner question, see ADR-0002 item 7), and sends the ID token to the API. The API verifies every token with the Firebase Admin SDK, configured only by environment values; production refuses test tokens and the emulator. Roles and memberships are read from PostgreSQL on every request.

**Who may do what.**
| Person | Can |
|---|---|
| Signed in, verified phone, no masjid | Register a masjid (pending) and become its president; one masjid per phone |
| Signed in with a waiting invite for that phone | Join with the role the invite names (the role comes from the invite, never from the invitee) |
| President | Upload proof documents and submit; invite, edit, cancel and revoke members; set settings. Exactly one per masjid |
| Vice president (up to two) | Approval rights of the president (vouchers, transfers, corrections, opening balances, approve and publish); cannot manage members, change settings or record money |
| Treasurer, committee | As in the role matrix (ADR-0003) |
| Platform owner (phones in `PLATFORM_OWNER_PHONES`, or the CLI) | See the verification queue and documents, verify or reject with a reason; nobody else gets these routes (403) |

**Flow.** Sign in by phone code, then: a waiting invite is claimed on first verified sign-in; with none, the Register screen creates a pending masjid. A pending masjid uses every staff feature, but publishing is refused and the public page shows "not published". The president uploads documents (JPEG, PNG, WebP or PDF) and submits; the owner verifies or rejects (a rejected masjid can resubmit). Verified means publishing and the public page open. Invites are sent from the president's own phone through WhatsApp or SMS (the app opens a ready message with a link; the link carries no secret); the server sends no SMS.

**Where data lives.** Memberships, invites, institution status and verification metadata are PostgreSQL rows (migrations 0010 to 0014: vice president role, institution status, cancelled invites, verification documents, decision time). Document bytes are stored and protected like bill photos (ADR-0021) and never appear in public output. Firebase holds only the sign-in identity (accepted US processing exception). Registration and documents work online only; documents are never saved on the phone or in the waiting queue. The queue stays encrypted on the phone and sends only after the same person signs in again.

**Routes.**
- `POST /api/v1/institutions` registers a masjid.
- `GET /api/v1/members`, `POST /api/v1/members/invites`, `PATCH` and `DELETE /api/v1/members/invites/:id` (the first-president invite from setup is refused), `POST /api/v1/members/:appUserId/revoke`.
- `POST /api/v1/verification/documents?kind=...` with an `Idempotency-Key`, `GET /api/v1/verification`, `GET /api/v1/verification/documents/:id`, `POST /api/v1/verification/submit`.
- Owner only: `GET /api/v1/platform/verifications`, `GET /api/v1/platform/documents/:id`, `POST /api/v1/platform/institutions/:id/decision`. The owner can also decide from a terminal with `npm run verify:masjid`, which writes to the database directly and is audited as the system actor `platform-owner-cli`.
- A request that changes data runs as one transaction, and the answer is sent only after the COMMIT (a failed COMMIT answers 500, never 201).

## Boundaries
Defined in [ADR-0004](decisions/ADR-0004-stack-and-boundaries.md); enforced as [guardrails](guardrails.md).

## Where to read more
| Topic | Home |
|---|---|
| Mosque isolation | [ADR-0001](decisions/ADR-0001-tenancy-isolation.md) |
| Sign-in | [ADR-0002](decisions/ADR-0002-identity-firebase-auth.md) |
| Roles | [ADR-0003](decisions/ADR-0003-authorization-matrix.md) |
| API contract | [ADR-0005](decisions/ADR-0005-api-contract.md) |
| Offline and sync | [ADR-0008](decisions/ADR-0008-offline-sync.md) |
| Deployment and secrets | [ADR-0012](decisions/ADR-0012-secrets-environments-deployment.md) |
| Backups and operations | [ADR-0015](decisions/ADR-0015-operations-backups.md) |

## Planned paths (do not exist yet)
Registered in `tools/checks/drift-config.json`: `apps`, `packages`, `.env.example`, `documentation/task_runs`, `documentation/phase0_gate.md`, `documentation/phase1_plan.md`.
