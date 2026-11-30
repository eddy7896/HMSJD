# ADR-0009: English and Urdu with right-to-left layout

- **Status:** Accepted (2026-11-30, owner, Gate 2)
- **Plan / module:** Phase 0 spike, all phases
- **Builds on:** ADR-0004
- **Origin:** Decided by the owner; mechanism proposed by the assistant

## Context
Urdu in Nastaliq is required at launch, including print. Rendering and line height on low-cost phones and in PDF are unverified.

## Decision
1. Languages are English and Urdu. Each user chooses; English is shown first until they do, with the choice offered at first launch.
2. All visible text comes from translation files. Layouts use start and end, not left and right.
3. Machine or AI drafts are marked unreviewed until a person who reads Urdu approves them.
4. A Nastaliq font licensed for app, web and print is bundled; none is chosen yet.
5. Money is shown with Indian digit grouping and Western digits.
6. A spike in Phase 0 tests Nastaliq in the app and in the PDF on a low-cost phone before screens are built.

## Alternatives considered
- **Detect from phone settings:** the owner chose a per-user choice.

## Consequences
- Needs an Urdu reviewer before the pilot.
- Public pages need a language switch and a small enough font download.

## Enforcement
| Rule | Check |
|---|---|
| No untranslated visible text | Drift rule |
| Same keys in both languages | Test |

## Open decisions
None.

## Status of the work
Not built.
