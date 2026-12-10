# ADR-0020: Staff web app (PWA) as the first-release proof of concept

- **Status:** Accepted (2026-12-10, owner)
- **Plan / module:** Whole first release (M1 to M5)
- **Builds on:** ADR-0002, ADR-0004, ADR-0008, ADR-0010, ADR-0016
- **Origin:** Decided by the owner (staff web app first, whole first release scope); technical choices proposed by the assistant

## Context
Before building the full Flutter Android app and running Phase 4 pilot readiness, the owner chose to test and prove the first-release product end to end as an installable staff web app (PWA) using made-up data ([staff PWA design](../specs/2026-12-06-staff-pwa-design.md)). The server, database, permissions, money rules, offline sync rules, and API contract carry over unchanged to the later Flutter app.

## Decision
1. **Staff app first as a PWA:** Add `apps/staff-web` (React, built with Vite, installable PWA) for the proof of concept. Defer `apps/mobile` (Flutter) until after the M5 try-out and written review.
2. **Backend and public web unchanged:** `apps/api` (Fastify + PostgreSQL), `apps/public-web` (Next.js), `packages/contracts`, and `packages/permissions` remain as decided; `apps/staff-web` and `apps/public-web` stay separate so public code never holds staff features.
3. **Browser offline storage and encryption:** For the proof of concept, offline records and bill photos are stored in the browser's database (requesting persistent storage) and encrypted with a key unlocked by an app PIN. Screen-lock unlock and SQLCipher wait for Flutter.
4. **Browser trials before skeletons:** Two browser trials replace the Android-only `P0-7` and `P0-8` spikes in M1: (a) browser storage persistence on a low-cost Android phone, and (b) Urdu Nastaliq rendering and A4 browser-to-PDF print.
5. **Milestones M1 to M5:** Deliver in five milestones — M1 Foundation, M2 *Chanda*, M3 Cash and spending, M4 Reports and public page, M5 Try-out (online test copy with made-up data, behind an extra password, using test sign-in numbers). Phase 4 (pilot readiness) waits until after the Flutter decision.
6. **Proof of concept boundary:** Reusing `apps/staff-web` for real mosques is not approved by this decision; real-mosque use requires Phase 4 and a fresh review of browser storage and encryption.

## Alternatives considered
- **Flutter immediately (original ADR-0004/0016 path):** avoids rebuilding staff screens later, but slows down early product validation and requires Android-specific spikes before any end-to-end try-out.
- **Clickable demo without server (Option A) or single-journey prototype (Option B):** faster, but Option A proves nothing about money or sync, and Option B does not show the whole first release.

## Consequences
- Staff screens, browser offline database, PIN encryption, and client sync code will be rebuilt in Flutter later; `apps/api`, PostgreSQL schema, permissions, contracts, tokens, and translations carry over.
- Browser storage is weaker than SQLCipher + Android keystore and can be cleared by the user or OS; the app must show unsent entry count and age.

## Enforcement
| Rule | Check |
|---|---|
| `apps/staff-web` never connects to PostgreSQL or uses banned dependencies | Drift rule (`client-db`, `banned-dependency`, `firestore-import`) |
| `apps/staff-web` obeys RTL and design token rules | `design-check.mjs scan`, `rtl-physical`, `money-float` |
| No real mosque data before Phase 4 | Review gate before M5 and Phase 4 |

## Open decisions
None.

## Status of the work
Accepted. Not built; M1 trials and `P0-5` skeletons are next.
