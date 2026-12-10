# Design: staff web app as the proof of concept

Purpose: how the first release is built as a web app, to be tested before a later Flutter app.
Status: 2026-12-10, **accepted** by the owner and recorded in [ADR-0020](../decisions/ADR-0020-staff-web-first.md). Nothing here is built yet.

Marks: **[owner]** the owner said it; **[call]** the assistant's choice, for the owner to check.

## Why
- **[owner]** Test and prove the concept before moving to the complete app ecosystem.
- **[owner]** Build both apps. The staff app starts as an installable web app (PWA) and moves to Flutter later.
- **[owner]** Scope is the whole first release (option C).
- **[call]** Only made-up data. It is tried by the owner, and perhaps shown to a possible pilot mosque.

## Goals
1. A treasurer, president and committee member can do every first-release job in a phone browser, in English and Urdu, using made-up data.
2. The public can read a published month.
3. Money records are never lost, doubled or mixed across funds or mosques, including after offline use.
4. The server, database and API contract carry over to the Flutter app.

## Success: when to move to Flutter **[call]**
- A full made-up month runs from households to the published page.
- A day of offline entries syncs with none lost and none doubled, including after forced failures.
- A person who reads Urdu confirms the screens and the printed A4 report.
- Someone who did not build it records *chanda* and a voucher without help.
- The owner has seen what the browser could not do well, and lists it for the Flutter app.

## Not in this proof of concept
- Real data, a live production server, backups and restore drill, paid SMS, lawyer review (Phase 4).
- The Flutter app.
- Anything already out of scope in the [brief](../project_brief.md), apart from the staff web app.
- **[call]** An iPhone promise. The web app may open on an iPhone, but only Android Chrome is tested.

**This fails if** it is quicker only because isolation, permissions, money rules or sync were skipped.

## Approaches
| Approach | Gives | Costs | Result |
|---|---|---|---|
| A: clickable demo, no server | Fast reactions to screens | Proves nothing about money or sync | Not chosen |
| B: one working journey | Tests the riskiest part early | Does not show the whole product | Recommended by the assistant, not chosen |
| **C: whole first release as a web app** | Shows whether the whole product works | Large; staff screens are built again in Flutter | **Chosen by the owner** |

**[call]** To keep B's benefit, B's journey is built first inside C (milestone M2), and can be tried before the rest.

## Parts
| Part (planned) | What it is | Note |
|---|---|---|
| `apps/api` | Fastify and PostgreSQL, as in [ADR-0004](../decisions/ADR-0004-stack-and-boundaries.md) and [ADR-0019](../decisions/ADR-0019-api-layers.md) | Unchanged |
| `apps/staff-web` | Installable staff web app | **[call]** React, built with Vite: a phone app that works offline needs no server-drawn pages. Versions unverified |
| `apps/public-web` | Next.js public page | Unchanged; stays separate so public code never holds staff features |
| `packages/contracts`, `packages/permissions` | API description and role matrix | Dart client generation waits for Flutter |
| `apps/mobile` | Flutter app | Deferred |

## What stays the same
All [guardrails](../guardrails.md), the [code rules](../code_rules.md), the [product rules](../SSOT.md) for money, funds, approvals, roles and public output, the [design tokens](../design-system/design-system.md), and both languages. The server decides; the web app is not trusted.

## What changes in the browser
| Topic | Proof of concept **[call]** | Limit |
|---|---|---|
| Offline records | Saved in the browser's database; the app asks for persistent storage and shows how many entries are unsent and how old | The browser may refuse the request ([MDN](https://developer.mozilla.org/docs/Web/API/StorageManager/persist)). Clearing site data or losing the phone loses unsent entries |
| Encryption | Records and bill photos are encrypted with a key unlocked by an app PIN | Weaker than the planned Android app: a short PIN can be guessed by someone who copies the data, and harmful script on the page could read it while unlocked |
| Sync | Runs when the app is open and online, and on reopening | Background sync is not available in all browsers ([MDN](https://developer.mozilla.org/docs/Web/API/Background_Synchronization_API)), so it is not relied on |
| Offline unlock | App PIN only | Screen-lock unlock waits for Flutter |
| Sign-in | Test codes with a local Firebase emulator; no real SMS | The online test copy sits behind an extra password and uses test numbers (Firebase support unverified) |
| Photos and signatures | Camera or file picker, shrunk on the phone; witness signs on screen | Quality on low-cost phones unverified |
| A4 report | Printed to PDF from the browser, from the server's approved figures | Urdu and page layout unverified. If the trial fails, the API makes the PDF |
| Security | Strict content security policy, no third-party scripts, escaped user text | Needs tests |

Rules from [ADR-0008](../decisions/ADR-0008-offline-sync.md) hold: an entry leaves the queue only when the server confirms it, rejected entries stay visible, approvals and publication need a connection, and one account never sees another's queue. A role's restricted data is never stored on its phone.

## Order of work
Each milestone gets its own plan and pull requests. Task numbers refer to the [Phase 0 plan](../phase0_plan.md) and [implementation plan](../implementation_plan.md).

| Milestone | Contains | Can be tried |
|---|---|---|
| M1 Foundation | Two browser trials (storage; Urdu and print), then P0-5, P0-6, P0-9 for the web | Trial results; sign-in checks |
| M2 *Chanda* | P1-1 to P1-3c | Record offline, sync, see balances |
| M3 Cash and spending | P2-1 to P2-5 | A week of entries and approvals |
| M4 Reports and public page | P3-1 to P3-3 | A published month |
| M5 Try-out | **[call]** Online test copy, then a written review against the success list | Use on a phone by link; decide on Flutter |

**[call]** Everything runs on the owner's computer until M5. Installing a web app on a phone needs HTTPS, so M5 needs a domain name and a test setup on the server, separate from any future production. The server has not been inspected.

The two trials replace the Android versions of P0-8 and P0-7:
- **Storage trial:** on a low-cost Android phone, save entries offline, restart the phone, fill storage, and record what survives and what the browser grants. Testing on a computer comes first, but does not prove the phone.
- **Urdu and print trial:** Urdu on screen and a two-page A4 print, judged by the four conditions in the [ADR-0004](../decisions/ADR-0004-stack-and-boundaries.md) amendment.

## Decisions to change after approval
A new decision record will say the staff app is built first as a web app, and will amend:

| Record | Change |
|---|---|
| [ADR-0004](../decisions/ADR-0004-stack-and-boundaries.md) | Adds `apps/staff-web`; defers Flutter; the PDF trial uses the browser |
| [ADR-0008](../decisions/ADR-0008-offline-sync.md) | Browser storage and PIN encryption for the proof of concept |
| [ADR-0016](../decisions/ADR-0016-delivery-phases.md) | Milestones above; Phase 4 comes after the Flutter decision |
| [ADR-0002](../decisions/ADR-0002-identity-firebase-auth.md) | How the online test copy signs in without real SMS |
| [ADR-0010](../decisions/ADR-0010-design-foundation.md) | Touch and accessibility floor applied to the web |

The brief's out-of-scope list, product rules A-6 and L-3, modules, plans, code rules (interface rows), glossary and Project Hub are updated with it.

**Reusing the web app for real mosques** is not approved by this design. It would need Phase 4, and a fresh look at browser storage and encryption.

## Carried to Flutter, and rebuilt
| Carries over | Rebuilt |
|---|---|
| API, database, permissions, money rules, sync rules and their server tests, tokens, translations, lessons from the try-out | Staff screens, offline database, encryption, sync code on the phone |

## What the owner needs to provide
| When | What |
|---|---|
| M1 trials | A low-cost Android phone, a way to print, a person who reads Urdu |
| M5 | A domain name and access to the server |

## Left to the builder
Libraries for the browser database, forms, translation and tests (each checked under code rule SEC-10), screen layout within the design system, and the plan for each milestone.
