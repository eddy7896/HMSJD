# ADR-0010: Design foundation

- **Status:** Accepted (2026-11-30, owner, Gate 2)
- **Plan / module:** Phase 0
- **Builds on:** ADR-0009
- **Origin:** Decided by the owner (accessibility, own brand guide); details proposed by the assistant

## Context
Users have mixed digital literacy and low-cost phones, often outdoors. The owner will make a brand guide in Claude Design; it does not exist in the repository yet.

## Decision
1. Colour, type and spacing come from named design tokens. Screens do not hard-code them.
2. Text contrast is at least 4.5:1; large text and controls at least 3:1.
3. Touch targets are at least 48 by 48 dp.
4. Every status uses text or an icon as well as colour.
5. Screen readers can use every core task.
6. Until the brand guide arrives, plain placeholder tokens are used. The owner's guide is not edited by an agent.

## Alternatives considered
- **Wait for the brand guide before building:** tokens let it arrive later.

## Consequences
- The brand guide must meet the contrast rules.

## Enforcement
| Rule | Check |
|---|---|
| Token contrast | Test |
| No hard-coded colours | Drift rule |
| Screen reader use | Manual check at each phase gate |

## Open decisions
None.

## Status of the work
Not built.

## Amendment (2026-12-10): web proof of concept ([ADR-0020](ADR-0020-staff-web-first.md))
Touch target (48 by 48 CSS px/dp), contrast, status-text, and screen-reader requirements apply to `apps/staff-web` as well as `apps/public-web` and the later `apps/mobile`.
