# ADR-0017: Design direction, Masjid Green

- **Status:** Proposed (to be superseded by [ADR-0022](ADR-0022-design-direction-warm-gold.md) if the owner approves it)
- **Plan / module:** Phase 0
- **Builds on:** ADR-0009, ADR-0010. If accepted, it replaces the placeholder tokens of ADR-0010 decision 6.
- **Origin:** Direction, personality, reference and theme decided by the owner; values proposed by the assistant

## Context
No brand material exists. ADR-0010 sets the accessibility floor. On 2026-11-30 the owner chose: trustworthy, clear and calm; payments-app clarity; light theme only; the Masjid Green direction.

## Decision
1. The [design system](../design-system/design-system.md) and its [tokens](../design-system/tokens.json) are the design source.
2. The accent is `#0b6b50`. English uses Inter; Urdu uses Noto Nastaliq Urdu.
3. The first release is light only.
4. Success is never shown by colour alone or as a filled button, because the accent is also green.
5. The logo is concept B, three columns under one arched roof, chosen by the owner on 2026-11-30 over the assistant's recommendation of concept A. The name and trademark check is still needed before use.
6. A later brand guide from the owner takes priority; the rest of ADR-0010 still applies.

## Alternatives considered
- **Clear Blue** (`#1257c4`, Noto Sans), recommended by the assistant because it keeps green free for status.
- **Ink Teal** (`#0a6470`, Noto Sans and Gulzar): Gulzar has only a regular weight.

## Consequences
- Accent and success colours are close, so review must watch for confusion.
- Nastaliq line height, sizes and font loading stay unverified until task P0-7.
- The logo needs the owner's name and trademark check, and is not tested at 16px.

## Enforcement
| Rule | Check |
|---|---|
| Token contrast, sizes and generated files | E-DS |
| Raw values and listed breaches in web code | E-DS scan (does not read Dart) |
| Status not by colour alone | Review |

## Open decisions
None for the boards: the owner approved them on 2026-11-30, and the Urdu size fixes on the sample screen the same day. Android rendering is still unverified (task P0-7).

## Status of the work
Tokens, boards and logo concepts written. No screen is built.
