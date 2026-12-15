# Module: Sign-in and members

Purpose: the plan for sign-in and members.
Status: plan (2026-11-30); Phase A of ADR-0023 (registration, invite edit and cancel, verification documents, owner decision, vice president) built in the API on 2026-12-15.

## What the owner asked for
Staff sign in by phone code; a president manages members.

## Rules that bind it
ADR-0001, ADR-0002, ADR-0003; G1, G2

## Workflow
Admin sets up mosque and president; president invites by phone; first verified sign-in binds membership; revocation applies at next request.

## Routes added by ADR-0023 (API)
`POST /api/v1/institutions`; `PATCH` and `DELETE /api/v1/members/invites/:id`; `POST /api/v1/verification/documents`, `GET /api/v1/verification`, `GET /api/v1/verification/documents/:id`, `POST /api/v1/verification/submit`; owner only: `GET /api/v1/platform/verifications`, `GET /api/v1/platform/documents/:id`, `POST /api/v1/platform/institutions/:id/decision`.

## Data
Users, memberships, institutions

## Screens
Sign-in, offline unlock, members, mosque switch

## Tasks
P0-9, P1-1

## Evals to write first
E-AUTH, E-TEN, E-RBAC

## Not in scope
Household or public accounts

## Dependencies
Firebase project; billing only before pilot

## Open decisions
None
