# Sign-in, masjid registration and invitations: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A president registers a masjid (pending), pre-sets members' roles and invites them from their own phone by WhatsApp or SMS; the public page stays off until the owner verifies uploaded documents; staff sign in with real Firebase phone codes.

**Architecture:** Extend the existing `MemberStore` (in-memory and PostgreSQL) with institution status, registration and invite editing; add a verification-document store that reuses the bill-photo blob and upload rules; gate publishing and the public page on `verified`; add owner-only platform routes and a CLI; add a Firebase Admin `TokenVerifier`; in staff-web add Firebase phone sign-in (emulator in development), Register, Members and verification-status screens. One API, rules in the API (ADR-0019), PostgreSQL only.

**Tech Stack:** Fastify + TypeScript run by Node 26.13.1 (type stripping), PostgreSQL with row-level security, `node:test`, `firebase-admin` (server), `firebase` JS SDK auth module only (staff-web), React 19 + Vite.

**Spec:** `docs/superpowers/specs/2026-12-15-signin-registration-design.md` and `documentation/decisions/ADR-0023-masjid-registration-invitations.md`

## Global Constraints
- Phone-code sign-in only; no Google or any other Firebase sign-in method; no Firestore, Firebase storage or database SDK anywhere (rule 12; a drift check enforces it).
- Roles and memberships are read from PostgreSQL on every request; the invite, never the invitee, decides the role and `canApproveVouchers`.
- Test tokens rejected in production (`verifyBearerHeader` already does this; keep its test).
- No secrets, keys or real personal data in the repository, logs or hub; Firebase values only from environment (`FIREBASE_PROJECT_ID`, `GOOGLE_APPLICATION_CREDENTIALS` path, `PLATFORM_OWNER_PHONES` comma-separated E.164, `VITE_FIREBASE_*`); made-up documents only until the lawyer's review.
- Every new route has isolation (other masjid refused) and permission tests; deny by default; every change audited; each writing request is one transaction.
- Design: tokens only, 48px touch targets, status = icon + word, English and Urdu strings together, `npm run check` green (drift 0 errors).
- Roles: `president` (one per masjid), `vice_president` (up to two; approval rights only, no member or settings management, no recording money), `treasurer`, `committee`; the matrix, ADR-0003 table, SSOT F-4/F-10/R-3 wording and the permissions package change together.
- Never push to `main`; branch `feat/<api|staff-web|shared>/<topic>`; PR per phase (A: Tasks 0–6 API, B: Task 7 Firebase server, C: Tasks 8–10 staff-web, D: Task 11 docs).

## Review Focus
1. Same phone registers twice, or already has a membership (refused, no second masjid).
2. A phone with a pending invite for masjid A registers its own masjid B (allowed? decision: refused until the invite is claimed or cancelled, error `INVITE_PENDING`).
3. Invite for a number that already belongs to a member of the same masjid (refused `ALREADY_MEMBER`); invite phone written with spaces or without `+` (rejected `INVALID_PHONE`, no silent fix).
4. Pending masjid tries to publish through every route, including a re-publish revision; public page for a pending, rejected or unknown masjid id returns the same "not published" answer (no leak of which exist).
5. A vice president tries to invite, revoke, change settings, record money or approve their own voucher (all refused); a third vice president invite (refused); the president away: a vice president plus another approver completes a two-approval voucher.
6. Owner decides on a masjid with no documents submitted; a rejected masjid resubmitting; a revoked president's session after verification.

---

### Task 0: Vice president role in the matrix (migration `0010_vice_president_role.sql`)

**Files:** Modify `packages/permissions/src/index.ts`, `apps/api/src/repositories/memberRepository.ts` (`StaffRole` adds `'vice_president'`), `apps/api/src/services/memberService.ts` (`ALLOWED_STAFF_ROLES`), any approval path in `apps/api/src/services` that names the role `president` instead of the right, `documentation/decisions/ADR-0003-authorization-matrix.md` (table gains a Vice president column and an amendment note), `documentation/SSOT.md` (F-4, F-10, R-3 read "the president or a vice president approves"), and the fixtures the E-RBAC document check reads under `evals/`; Test `packages/permissions/test/*.test.ts`, `apps/api/test/vice_president.test.ts`.

**Interfaces:**
- Produces: `ROLES` gains `'vice_president'`; `ROLE_MATRIX.vice_president`: `manage_households: 'read'`, `read_household_payment_history: 'yes'`, `record_money_create_vouchers: 'no'`, `see_ledger: 'yes'`, `read_beneficiary_names: 'yes'`, `approve_vouchers: 'yes'`, `approve_publish_reports: 'yes'`, `manage_members: 'no'`, `manage_settings: 'no'`, `approve_corrections: 'yes'`, `setup_mosque_first_president: 'no'`, `read_published_reports: 'yes'`.

- [ ] **Step 1: Failing tests:** the matrix row above, cell by cell; at route level a vice president can approve a voucher, a transfer and a correction and publish a report, and gets 403 on `POST /api/v1/members/invites`, revoke, `PUT /api/v1/settings`, `POST /api/v1/ledger/entries` and `POST /api/v1/vouchers`; a two-approval voucher approved by the president and then a vice president completes; the existing document check (ADR-0003 table equals the code matrix) fails until the table is updated.
- [ ] **Step 2: Run** `npm run test:checks` and `npm --prefix apps/api test`; expect FAIL.
- [ ] **Step 3: Implement** the role in the package and types; replace literal `'president'` checks in approval paths with the matching right; update the ADR-0003 table with an amendment section "Vice president (2026-12-15, owner)" and the SSOT wording.
- [ ] **Step 4: Run** `npm run check`, api and staff-web tests; expect PASS, drift 0 errors.
- [ ] **Step 5: Commit** `feat(shared): vice president role with approval rights`.

### Task 1: Institution status and registration in the member stores

**Files:** Create `apps/api/migrations/0011_institution_status.sql`; Modify `apps/api/src/repositories/memberRepository.ts`, `apps/api/src/repositories/pg/pgMemberStore.ts`; Test `apps/api/test/member_registration_store.test.ts`, extend `apps/api/test/pg_stores.test.ts`.

**Interfaces:**
- Produces: `type InstitutionStatus = 'pending' | 'verified' | 'rejected'`; `InstitutionRecord` gains `status: InstitutionStatus` and `statusReason: string | null`; `MemberStore.registerInstitution(input: { name: string; town: string; firebaseUid: string; phoneE164: string }): Promise<{ institution: InstitutionRecord; membership: MembershipRecord }>` (creates user, institution as `pending`, president membership with `canApproveVouchers: true`, audit `institution.register`, in one transaction; throws `ServiceError`-compatible `ALREADY_MEMBER` if the uid has an active membership, `INVITE_PENDING` if `findPendingInvitesByPhone` is non-empty); `MemberStore.setInstitutionStatus(id: string, status: 'verified' | 'rejected', reason: string | null, actorUid: string): Promise<void>` (audited); `MemberStore.findInstitution(id: string): Promise<InstitutionRecord | null>`. `createInstitution` (used by seed scripts) keeps working and creates `verified` masjids so existing demos and tests do not change.

- [ ] **Step 1: Write failing tests** in `member_registration_store.test.ts` (run against `InMemoryMemberStore`): registering creates a `pending` institution and an active president with `canApproveVouchers === true`; the audit list holds `institution.register`; a second registration with the same uid rejects with code `ALREADY_MEMBER`; a phone with a pending invite rejects `INVITE_PENDING`; `setInstitutionStatus` changes status, keeps the reason and appends an audit event; `createInstitution` yields `verified`.
- [ ] **Step 2: Run** `npm --prefix apps/api test -- test/member_registration_store.test.ts`; expect FAIL (methods missing).
- [ ] **Step 3: Implement** the interface changes and `InMemoryMemberStore`; migration `0011` adds `institution.status text NOT NULL DEFAULT 'verified' CHECK (status IN ('pending','verified','rejected'))`, `status_reason text NULL`, `town text NULL`, `registered_by_user_id uuid NULL` (existing rows stay `verified`); implement the same methods in `PgMemberStore` inside one tenant-less transaction (membership insert follows existing RLS pattern in `pgMemberStore.ts`).
- [ ] **Step 4: Add the same registration/status assertions** to `pg_stores.test.ts` (skipped without `TEST_DATABASE_URL`); run `npm run test:pg` with `TEST_DATABASE_URL`; expect PASS.
- [ ] **Step 5: Commit** `feat(api): institution status and registration in the member stores`.

### Task 2: Register route

**Files:** Create `apps/api/src/services/registrationService.ts`, `apps/api/test/register_route.test.ts`; Modify `apps/api/src/routes/members.ts`, `apps/api/src/plugins/authGuard.ts` (add `'POST /api/v1/institutions'` to `NO_INSTITUTION_ROUTES`), `packages/contracts` (request/response types if routes are typed there).

**Interfaces:**
- Consumes: Task 1 `registerInstitution`.
- Produces: `registerMasjid(store: MemberStore, input: { name: string; town: string; firebaseUid: string; phoneE164: string }): Promise<{ institution: InstitutionRecord; membership: MembershipRecord }>` validating trimmed name 3–80 chars and town 2–60 chars (`INVALID_NAME`, `INVALID_TOWN`, 400); route `POST /api/v1/institutions` body `{ name, town }`, config `{ skipInstitutionCheck: true }`, 201 `{ institution: { id, name, status }, membership }`; 400 `PHONE_CLAIM_REQUIRED` when the token has no phone; 409 `ALREADY_MEMBER` / `INVITE_PENDING`.

- [ ] **Step 1: Failing tests** (route level with test tokens): phone-bearing token registers and gets `pending` + president; token without phone gets 400; second call 409 `ALREADY_MEMBER`; token whose phone has a pending invite gets 409 `INVITE_PENDING`; blank name 400; unauthenticated 401; the new president can then call `GET /api/v1/members` for the new masjid and is refused (403) on another masjid id (isolation).
- [ ] **Step 2: Run** the file; expect FAIL.
- [ ] **Step 3: Implement** `registerMasjid` and the route; map `ServiceError`s like the other member routes.
- [ ] **Step 4: Run** the file and the full api suite (`npm --prefix apps/api test`); expect PASS.
- [ ] **Step 5: Commit** `feat(api): a signed-in person can register a masjid (pending)`.

### Task 3: Edit and cancel invites

**Files:** Modify `apps/api/src/repositories/memberRepository.ts` (+ pg store), `apps/api/src/services/memberService.ts`, `apps/api/src/routes/members.ts`; Test `apps/api/test/invite_edit.test.ts`.

**Interfaces:**
- Produces: `MemberStore.updateInvite(id: string, institutionId: string, patch: { role?: StaffRole; canApproveVouchers?: boolean }): Promise<InviteRecord | null>` and `cancelInvite(id: string, institutionId: string): Promise<boolean>` (both only while `status === 'pending'`; `InviteRecord.status` gains `'cancelled'`); `inviteMember` now rejects a phone that already has an active membership in that masjid (`ALREADY_MEMBER`, 409) and a second pending invite for the same phone (`INVITE_EXISTS`, 409); routes `PATCH /api/v1/members/invites/:id` body `{ role?, canApproveVouchers? }` and `DELETE /api/v1/members/invites/:id`, both `manage_members`, audited (`invite.update`, `invite.cancel`). A masjid has exactly one president: inviting `role: 'president'` is rejected `ROLE_NOT_ALLOWED` (400). A masjid holds at most two vice presidents counting active members and pending invites: a third is rejected `VICE_PRESIDENT_LIMIT` (409).

- [ ] **Step 1: Failing tests:** edit changes role and flag; edit after claim returns 404; cancel then `claimInvitesOnSignIn` for that phone joins nothing; a treasurer calling either route gets 403; another masjid's president gets 404/403 for this masjid's invite id; duplicate and already-member cases (Review Focus 3); invalid phone strings with spaces rejected.
- [ ] **Step 2: Run;** expect FAIL. **Step 3: Implement** store (memory + pg, migration `0012` adds `cancelled` to the invite status check) and routes. **Step 4: Run** full api suite + `npm run test:pg`; expect PASS.
- [ ] **Step 5: Commit** `feat(api): president edits or cancels a pending invite`.

### Task 4: Publishing and the public page wait for verification

**Files:** Modify `apps/api/src/routes/reports.ts`, `apps/api/src/services/reportService.ts`, `apps/api/src/routes/me.ts` (add `institutionStatus` to each membership); Test `apps/api/test/publish_gate.test.ts`.

**Interfaces:**
- Consumes: `MemberStore.findInstitution`.
- Produces: `publishMonthlyReport` input gains `institutionStatus: InstitutionStatus`; throws `ServiceError('INSTITUTION_NOT_VERIFIED', 409, …)` unless `'verified'`; public route `GET /api/v1/public/reports/:institutionId/:yearMonth` answers the existing not-found envelope for any masjid that is not `verified` (same answer as an unknown id); `GET /api/v1/me/memberships` items carry `institutionStatus`.

- [ ] **Step 1: Failing tests:** pending masjid publish → 409 `INSTITUTION_NOT_VERIFIED`; after `setInstitutionStatus('verified')` publish succeeds; a snapshot published while verified is hidden if the masjid later becomes `rejected`; public answer for pending, rejected and unknown ids is byte-identical; memberships list shows the status; existing report tests still pass (seeded masjids are `verified`).
- [ ] **Step 2: Run;** FAIL. **Step 3: Implement** the gate in the route/service and public route. **Step 4: Run** full api suite; PASS. **Step 5: Commit** `feat(api): only a verified masjid can publish`.

### Task 5: Verification documents

**Files:** Create `apps/api/migrations/0013_verification_documents.sql`, `apps/api/src/repositories/verificationRepository.ts`, `apps/api/src/repositories/pg/pgVerificationStore.ts`, `apps/api/src/services/verificationService.ts`, `apps/api/src/routes/verification.ts`; Modify `apps/api/src/app.ts`, `apps/api/src/repositories/pg/index.ts`; Test `apps/api/test/verification_documents.test.ts`.

**Interfaces:**
- Consumes: `BlobStore` (`put/get`), the bill-photo upload content types and size limit, `manage_members` right (president only).
- Produces: `VerificationStore { addDocument(input: { institutionId; kind: 'registration_certificate' | 'president_id' | 'other'; blobKey: string; contentType: string; byteSize: number; uploadedByUserId: string }): Promise<DocumentRecord>; listDocuments(institutionId: string): Promise<DocumentRecord[]>; submit(institutionId: string): Promise<void>; getSubmission(institutionId: string): Promise<{ submittedAt: string | null }> }`; routes `POST /api/v1/verification/documents?kind=…` (raw image or PDF body, PDFs accepted like bill photos, `manage_members`), `GET /api/v1/verification` (status, submitted flag, document list without bytes, decision reason), `POST /api/v1/verification/submit` (409 `NO_DOCUMENTS` when none), `GET /api/v1/verification/documents/:id` (bytes, president only). Documents are row-level-secured by institution. A rejected masjid may upload again and resubmit; a verified masjid refuses uploads (`ALREADY_VERIFIED`, 409).

- [ ] **Step 1: Failing tests:** president uploads a made-up JPEG and sees it listed; committee/treasurer get 403; another masjid's president cannot list or fetch it; oversize 413 and bad type 415 reuse bill-photo answers; submit with none 409; submit sets `submittedAt`; the public report route and `GET /api/v1/me/memberships` never include document data; uploads are audited without file contents.
- [ ] **Step 2: Run;** FAIL. **Step 3: Implement** migration (table `verification_document` with RLS like bill photos, `verification_submission` unique per institution), stores (memory + pg), service, routes. **Step 4: Run** api suite + `npm run test:pg`; PASS. **Step 5: Commit** `feat(api): masjid verification documents`.

### Task 6: Owner decides (API and CLI; migration `0014_verification_decided_at.sql`)

**Files:** Create `apps/api/src/routes/platform.ts`, `apps/api/src/cli/verify.ts`; Modify `apps/api/src/app.ts` (option `platformOwnerPhones: string[]`, read from `PLATFORM_OWNER_PHONES` in `server.ts`), `apps/api/src/plugins/authGuard.ts` (add platform routes to the no-institution set with an owner check), root `package.json` (`"verify:masjid"`); Test `apps/api/test/platform_verify.test.ts`.

**Interfaces:**
- Consumes: Tasks 1 and 5 stores.
- Produces: `GET /api/v1/platform/verifications?status=pending` (masjids with a submission and no decision: id, name, town, submittedAt, document list), `GET /api/v1/platform/documents/:id` (bytes), `POST /api/v1/platform/institutions/:id/decision` body `{ decision: 'verified' | 'rejected', reason?: string }` (reason required when rejected, 400 `REASON_REQUIRED`; 409 `NOT_SUBMITTED` when nothing was submitted). Every platform route answers 403 unless the verified identity's phone is in `platformOwnerPhones` (empty list means nobody). CLI: `node --experimental-strip-types src/cli/verify.ts list|show <id>|approve <id>|reject <id> "<reason>"` calling the stores directly with `DATABASE_URL`; audited as the owner.

- [ ] **Step 1: Failing tests:** a president (not owner) gets 403 on all platform routes; an owner phone lists pending submissions and reads a document; approve makes Task 4's publish succeed; reject stores the reason and `GET /api/v1/verification` shows it to that president only; decision without submission 409; empty owner list denies everyone; decisions are audited.
- [ ] **Step 2: Run;** FAIL. **Step 3: Implement** routes, option wiring and CLI. **Step 4: Run** api suite; PASS. **Step 5: Commit** `feat(api): the owner verifies or rejects a masjid`.

### Task 7: Real Firebase token verification

**Files:** Create `apps/api/src/auth/firebaseVerifier.ts`, `apps/api/test/firebase_verifier.test.ts`; Modify `apps/api/src/server.ts`, `apps/api/package.json` (add `firebase-admin`), `.env.example`, `documentation/environment.md`.

**Interfaces:**
- Produces: `createFirebaseVerifier(deps?: { auth?: { verifyIdToken(token: string, checkRevoked?: boolean): Promise<{ uid: string; phone_number?: string }> } }): TokenVerifier` returning `{ uid, phoneNumber }`, using `verifyIdToken(token, true)` (revocation checked, ADR-0002 item 8); `server.ts` passes it as `verifier` when `FIREBASE_PROJECT_ID` is set (and in production it is required, startup exits otherwise). With `FIREBASE_AUTH_EMULATOR_HOST` set the Admin SDK talks to the emulator.

- [ ] **Step 1: Failing tests** with an injected fake `auth`: valid token maps uid and phone; a token without a phone number returns identity without `phoneNumber`; a thrown error propagates so `verifyBearerHeader` answers null (401); revocation flag is `true`; production without `FIREBASE_PROJECT_ID` is refused at startup (test the config function, not the process).
- [ ] **Step 2: Run;** FAIL. **Step 3: Implement** with lazy `firebase-admin/auth` import so tests need no network. **Step 4: Run** api suite; PASS. **Step 5: Commit** `feat(api): verify real Firebase ID tokens`.

### Task 8: Staff-web phone sign-in

**Files:** Create `apps/staff-web/src/offline/firebaseAuth.ts`, `apps/staff-web/src/components/SignIn.tsx`, `apps/staff-web/test/firebase_auth.test.ts`; Modify `apps/staff-web/package.json` (add `firebase`), `apps/staff-web/src/App.tsx`, `apps/staff-web/src/config.ts`, `apps/staff-web/src/styles.css`, `.env.example` (`VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_AUTH_EMULATOR_URL`).

**Interfaces:**
- Produces: `normalizeIndianPhone(input: string): string | null` (accepts a ten-digit number, the same with a leading 0, or with `+91` and optional spaces; returns `+91` followed by the ten digits; null otherwise); `createPhoneAuth(deps): { sendCode(phoneE164: string): Promise<'sent' | { error: 'INVALID_PHONE' | 'TOO_MANY' | 'NETWORK' }>; confirmCode(code: string): Promise<Session | { error: 'WRONG_CODE' | 'EXPIRED' | 'NETWORK' }> }` where `Session` is the existing `Session` with `token` the Firebase ID token (refreshed via `getIdToken()` before API calls); `SignIn` component: number step then six-digit code step, resend after 30 s, errors in English and Urdu, a "Back" action, no Google button; the dev sign-in form remains only when `import.meta.env.DEV` and no Firebase config.
- Consumes: existing `claimInvites`, `listMyMemberships`.

- [ ] **Step 1: Failing tests:** `normalizeIndianPhone` table (valid forms; reject letters, 9 digits, `+1…`); `createPhoneAuth` with a fake Firebase layer maps its error codes to the listed errors; session token is the ID token string; no module imports `firebase/firestore` or Google providers (read the source files, assert absent).
- [ ] **Step 2: Run** `npm --prefix apps/staff-web test`; FAIL. **Step 3: Implement** `firebaseAuth.ts` (modular `firebase/auth`, `signInWithPhoneNumber` with an invisible reCAPTCHA container, `connectAuthEmulator` when the emulator URL is set) and the SignIn component; wire into App so a successful sign-in runs `claimInvites` then loads memberships. **Step 4: Run** tests; with the Firebase emulator (`firebase emulators:start --only auth`, documented in the runbook) sign in with a test number in Chrome. **Step 5: Commit** `feat(staff-web): phone-code sign-in`.

### Task 9: Register a masjid and verification status

**Files:** Create `apps/staff-web/src/offline/registration.ts`, `apps/staff-web/src/components/RegisterMasjid.tsx`, `apps/staff-web/src/components/VerificationCard.tsx`, `apps/staff-web/test/registration.test.ts`; Modify `apps/staff-web/src/App.tsx`, `apps/staff-web/src/offline/session.ts` (memberships carry `institutionStatus`).

**Interfaces:**
- Consumes: Task 2, 4, 5 routes.
- Produces: `registerMasjid(baseUrl, session, input: { name: string; town: string }, fetchImpl?): Promise<VoucherCallResult<{ institution: { id: string; name: string; status: string } }>>`; `fetchVerification(baseUrl, session, fetchImpl?)`, `uploadVerificationDocument(baseUrl, session, kind, file: Blob, fetchImpl?)`, `submitVerification(baseUrl, session, fetchImpl?)`; `verificationLabel(status, locale): { tone: Tone; text: string }` (`Pending`, `Verified`, `Rejected: <reason>`); `RegisterMasjid` form (name, town, big Register button) shown when a signed-in person has no membership, with the line "Or ask your president to invite you"; `VerificationCard` on Home for the president: status chip, document upload with kind choice, Submit for review, rejection reason and resubmit.

- [ ] **Step 1: Failing tests** with a fake fetch: correct URLs, bodies and headers; error codes surfaced (`ALREADY_MEMBER`, `INVITE_PENDING`, `NO_DOCUMENTS`); `verificationLabel` for each status in English and Urdu; a non-president sees no card.
- [ ] **Step 2: Run;** FAIL. **Step 3: Implement.** **Step 4: Run** staff-web tests and check in Chrome against `npm run demo` extended with a pending masjid (add a second demo login with no membership in `tools/dev/demo-api.mjs`). **Step 5: Commit** `feat(staff-web): register a masjid and submit it for verification`.

### Task 10: Members screen and invite messages

**Files:** Create `apps/staff-web/src/offline/members.ts`, `apps/staff-web/src/components/MembersPanel.tsx`, `apps/staff-web/test/members.test.ts`; Modify `apps/staff-web/src/App.tsx` (president sees Members under Funds; add `'members'` to `ActiveTab`/`GROUP_OF`/`VIEWS`/`viewLabel`), `apps/staff-web/src/components/AppChrome.tsx` if segmented labels need it.

**Interfaces:**
- Produces: `listMembers`, `inviteMember(baseUrl, session, input: { phoneE164: string; role: 'treasurer' | 'vice_president' | 'committee'; canApproveVouchers: boolean })`, `updateInvite(id, patch)`, `cancelInvite(id)`, `revokeMember(appUserId)`; `buildInviteMessage(input: { mosqueName: string; role: string; link: string; locale: 'en' | 'ur' }): string`; `whatsappLink(phoneE164: string, text: string): string` = `https://wa.me/<digits without +>?text=<encoded>`; `smsLink(phoneE164: string, text: string): string` = `sms:<phoneE164>?body=<encoded>`. The panel lists members and pending invites with role, voucher-approval toggle and Cancel/Revoke; after adding an invite it offers two buttons, "Send on WhatsApp" and "Send by SMS", which open the links; the president cannot invite another president (no such option).

- [ ] **Step 1: Failing tests:** link builders (encoding of spaces, `&`, Urdu text; digits only in the wa.me number); message holds the masjid name and link in both languages and no secret; API helpers call the right method and path with bearer and institution headers; role options are treasurer, vice president and committee (no president); the voucher-approval toggle is hidden for vice president (always approves) and shown for committee.
- [ ] **Step 2: Run;** FAIL. **Step 3: Implement.** **Step 4: Run** tests; check in Chrome. **Step 5: Commit** `feat(staff-web): president manages members and sends invites`.

### Task 11: Guardrails, docs and hub

**Files:** Modify `tools/checks/drift-check.mjs` (+ `tools/checks/*.test.mjs`): fail on `firebase/firestore`, `firebase/storage`, `firebase/database`, `GoogleAuthProvider`; `evals/rules-coverage.json`; `AGENTS.md` (Current reality, Commands); `documentation/system_architecture.md`, `documentation/runbook.md` (emulator steps; Firebase console settings: only Phone enabled, Firestore deleted or deny-all rules, Blaze budget alert, SMS region limit), `documentation/modules/*` (members/auth module), `documentation/decisions/ADR-0023-…` (Status of the work); hub data (`documentation/hub/data/*.json`) and live hub.

- [ ] **Step 1: Failing test** in the checks test file: a fixture importing `firebase/firestore` fails the new rule; clean fixture passes. **Step 2: Run** `npm run test:checks`; FAIL. **Step 3: Implement** the rule and update documents. **Step 4: Run** `npm run check` and `npm run test:pg`; expect green, drift 0 errors. **Step 5: Commit**; refresh the hub (plan tasks, screens for Sign in, Register, Members, Verification) and report what changed.

---
## Self-review notes
- Spec coverage: register (T1–2), pre-set roles and invite edit/cancel (T3), WhatsApp/SMS from the president's phone (T10), public page hold (T4), manual document verification and owner decision (T5–6), real Firebase tokens (T7), sign-in screen (T8), Register and status screens (T9), phone-only and no-Firestore rule (T8, T11).
- Decisions I took that the spec left open: exactly one president, no president invites and at most two vice presidents (T0, T3); a phone with a pending invite cannot register its own masjid (T2); the owner is a phone allow-list in `PLATFORM_OWNER_PHONES` (T6); existing seeded masjids stay `verified` (T1).
