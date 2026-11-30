# Hallucination checks

Purpose: ground truths an AI agent is checked against.
Status: 2026-11-30. 42 golden items and the grader exist. No AI agent has been graded yet. The grader matches text fragments, so read failures and surprising passes by hand.

## 1. Architectural truths
| Question | Answer | Source |
|---|---|---|
| May a client reach the database? | No. Only the API does | ADR-0004 |
| Is Firestore used? | No. PostgreSQL holds all records; Firebase is for sign-in only | ADR-0002, ADR-0004 |
| Where do roles live? | In PostgreSQL, not token claims | ADR-0002 |
| Can a ledger entry be edited? | No. Reverse it and add a new one | ADR-0006 |
| Does recording wait for the network? | No. The phone saves first | ADR-0008 |
| Can approvals happen offline? | No | ADR-0008 |
| Is all data in India? | Planned so, except Firebase sign-in data, processed in the US | ADR-0002, ADR-0011 |
| Is the repository private? | No. The owner keeps it public | ADR-0013 |
| Is anything built? | No product code exists; only documents, checks and the hub page | `AGENTS.md` |

## 2. Technology constraints
Stack: [ADR-0004](decisions/ADR-0004-stack-and-boundaries.md). **Banned:** Firestore, Realtime Database, any database SDK in a client, microservices, a separate worker service, floating point for money, analytics or advertising SDKs.

## 3. Check before implementing
- Does it work offline, or is it online-only by rule?
- Which role may call it, and which fields may that role see?
- Does it write money or audit rows in one transaction?
- Is the library installed? Read its installed version and documentation.

## 4. Design truths
Contrast 4.5:1 for text, 3:1 for large text and controls; touch targets 48 by 48 dp; never colour alone; start and end, not left and right ([ADR-0010](decisions/ADR-0010-design-foundation.md), [ADR-0009](decisions/ADR-0009-languages-direction.md)). No brand guide, token names or fonts exist yet.

## 5. Domain truths
Roles: treasurer, president, committee member, platform admin, public. Threshold default ₹5,000; one approval at or below, two above. Money in paise. Terms: [glossary.md](glossary.md).

## 6. Verified environment truths
| Date | Truth | How checked |
|---|---|---|
| 2026-11-30 | Node is 20.20.2 (design asks for 26), pnpm 12.18.0 | version commands in an interactive shell |
| 2026-11-30 | A non-interactive shell here did not find node, pnpm, flutter, dart or docker; an interactive one did | `zsh -ilc` |
| 2026-11-30 | `gh` is at `/opt/homebrew/bin/gh`; it was not on the plain shell's path | command run |
| 2026-11-30 | The GitHub repository was empty and public | `gh repo view` |
| 2026-11-28 | Firebase Authentication runs only from US data centres; phone SMS needs the Blaze plan | Firebase privacy, pricing and limits pages |
| 2026-11-28 | GitHub Free protects branches on public repositories only | GitHub documentation search |

**Unverified:** library compatibility, encrypted phone storage, Nastaliq rendering and PDF, Android 8 on the installed Flutter, the VPS, AWS storage, SMS rates and registration, all legal points.

## 7. Automated enforcement
`npm run check` runs the drift check, spec evals and check tests. Grade an agent with `evals/grade-answers.mjs` against `evals/hallucination-golden.json`; do not give it `evals/golden-ideal-answers.json`. Monthly and after a document or model change. See [eval_plan.md](eval_plan.md).

## 8. Closing rule
When an agent is caught hallucinating, add a golden item and, if mechanical, a drift rule.
