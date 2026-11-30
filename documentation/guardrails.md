# Guardrails

Purpose: limits that protect mosques, people, money and data, with how each is enforced.
Status: 2026-11-30. Some document, repository and pattern checks run locally (see [eval_plan.md](eval_plan.md)). **No runtime guardrail is enforced: there is no product code, and no CI.** "Planned" checks arrive with the feature.

## 0. Biggest fears
1. Wrong, missing or duplicated money records destroy a mosque's trust (G3, G6, G7, G9).
2. Donor or beneficiary identities are exposed (G1, G4, G8).

## G1. Mosque isolation
- **Guardrail (ADR-0001):** No request reads or writes another mosque's data. Membership comes from our database, never from the request alone.
- **Why:** exposure across mosques.
- **Enforced by:** API tenant wrapper and forced row-level security with a restricted database role.
- **Verification:** E-TEN (planned).
- **Exceptions:** none.

## G2. Authentication and authorization
- **Guardrail (ADR-0002, ADR-0003):** Every non-public route verifies the token on the server and denies unless the role matrix allows. Production rejects test tokens. Only a president grants roles; the platform admin appoints only through the audited setup tool.
- **Why:** unauthorized changes and reads.
- **Enforced by:** API.
- **Verification:** E-AUTH, E-RBAC (planned).
- **Exceptions:** published report routes and a health check are public.

## G3. Separation of duties
- **Guardrail (ADR-0007):** Nobody approves their own voucher or transfer, or approves twice. A cash count needs three different named people.
- **Why:** one person controlling money unchecked.
- **Enforced by:** API and database constraints.
- **Verification:** E-VCH, E-CASH (planned). That two names are two real people: review only.
- **Exceptions:** none.

## G4. Restricted identity fields
- **Guardrail (ADR-0003):** Fields and bill photos a role may not see are never sent to it or stored on its phone.
- **Why:** donor and beneficiary exposure.
- **Enforced by:** API response shaping and sync filtering.
- **Verification:** E-PRIV (planned). Names typed into free text or visible in photos: review only.
- **Exceptions:** none.

## G5. Gateway only, valid input, safe output
- **Guardrail (ADR-0004, ADR-0005):** Clients never reach the database or hold storage credentials; short-lived, single-object upload or download links issued by the API are the only direct storage access, if used. Every input is validated and unknown fields rejected. Errors reveal no internals. Rate limits apply.
- **Why:** bypassed rules and leaked internals.
- **Enforced by:** API and drift rules.
- **Verification:** E-API, drift `banned-dependency` (planned).
- **Exceptions:** whether storage links are used is decided in task P2-3 and recorded in an ADR amendment first.

## G6. Money
- **Guardrail (ADR-0006, ADR-0007):** Integer paise only. Ledger entries cannot be updated or deleted. Restricted funds never transfer out. No write overdraws a fund, except a synced offline payment, which is flagged.
- **Why:** silent loss or mixing of funds.
- **Enforced by:** database permissions, trigger, locks and API.
- **Verification:** E-FIN, project drift rule against floating-point money (planned).
- **Exceptions:** the flagged offline overdraft (ADR-0007).

## G7. Audit
- **Guardrail (ADR-0006):** Every change writes who, when, what and on whose behalf in the same transaction. Beneficiary views are logged. The application cannot alter audit rows.
- **Why:** disputes must be answerable.
- **Enforced by:** API and database.
- **Verification:** E-AUD (planned). Someone with full server access can still alter data.
- **Exceptions:** none.

## G8. Privacy, location and secrets
- **Guardrail (ADR-0011, ADR-0012):** Collect only listed fields. No personal data in logs, the Project Hub, tests or the repository. Only made-up data until the lawyer's review is recorded. Data stays in India except Firebase sign-in data. No analytics or advertising SDK. No secrets in the repository, logs or chat.
- **Why:** harm to people and legal exposure. Legal points are **unverified**.
- **Enforced by:** design, secret scan, drift rules.
- **Verification:** E-PRIV, E-SEC, drift `secrets-ignored` (planned). Data location and lawyer review: review only.
- **Exceptions:** Firebase sign-in data in the US (ADR-0002).

## G9. Offline and sync
- **Guardrail (ADR-0005, ADR-0008):** A queued item is recorded at most once and leaves the queue only on server confirmation. It is never silently dropped or overwritten. The server does not trust the phone's clock. Approvals, role changes and publication are never queued.
- **Why:** lost or doubled money records.
- **Enforced by:** app queue and API.
- **Verification:** E-SYNC (planned). A lost phone loses unsent items; this cannot be prevented.
- **Exceptions:** the user may discard unsent items after an explicit warning (ADR-0008).

## G10. Public output
- **Guardrail (ADR-0011):** Public routes read only published snapshots holding totals.
- **Why:** identifying a donor or beneficiary.
- **Enforced by:** a separate database role.
- **Verification:** E-REP (planned). Whether welfare lines identify someone: review by the president.
- **Exceptions:** none.

## G11. Communication
Not applicable in the first release: the app sends no messages itself. SMS codes are sent by Firebase for sign-in; sharing a receipt is a user's own action on their phone.

## G12. Availability and backups
- **Guardrail (ADR-0015):** No real data until encrypted off-server backups in India run, alerts work and a restore has been tested.
- **Why:** one server can be lost.
- **Enforced by:** Phase 4 gate.
- **Verification:** restore drill record; review.
- **Exceptions:** none.

## G13. Supply chain
- **Guardrail (ADR-0004):** No banned dependency; install from the lockfile; generated code is not edited by hand.
- **Why:** drift and bypassed boundaries.
- **Enforced by:** CI.
- **Verification:** drift `banned-dependency`, E-API (planned).
- **Exceptions:** none.

## G14. Agent safety
- **Guardrail (ADR-0013, ADR-0014):** An agent never pushes to `main`, merges, deploys, changes a security rule without an ADR, weakens a check, edits the owner's brand guide, or pushes to the public repository without checking the files for secrets and personal data.
- **Why:** irreversible or visible harm.
- **Enforced by:** local hook (planned, bypassable), habit. GitHub branch protection is off by the owner's choice (ADR-0013 amendment).
- **Verification:** review checklist.
- **Exceptions:** the one initial `main` commit of the empty repository (ADR-0013).

## G15. Scope
- **Guardrail (ADR-0016):** Nothing on the brief's out-of-scope list is built without the owner adding it to the plan.
- **Why:** one builder.
- **Enforced by:** plan review.
- **Verification:** review checklist.
- **Exceptions:** none.
