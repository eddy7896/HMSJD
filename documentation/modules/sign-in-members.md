# Module: Sign-in and members

Purpose: the plan for sign-in and members.
Status: plan, nothing built (2026-11-30).

## What the owner asked for
Staff sign in by phone code; a president manages members.

## Rules that bind it
ADR-0001, ADR-0002, ADR-0003; G1, G2

## Workflow
Admin sets up mosque and president; president invites by phone; first verified sign-in binds membership; revocation applies at next request.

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
