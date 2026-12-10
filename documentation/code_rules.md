# Code rules

Purpose: the engineering rules all code in this project follows, and how each is checked.
Status: 2026-12-01, **approved** by the owner. CR-2 is open. No app code exists, so most rules have no running check.

## How to use this
- **Who:** anyone, person or AI agent, who writes or reviews code. Name the rule ID in review findings.
- **Order:** accepted [ADRs](decisions/) and [guardrails](guardrails.md) win over this document.
- **Source:** the 60 backend, contract, code, interface, security and delivery rules of the Unslop kit (version 0.23.0), tailored to this project. Design and interaction rules are tailored separately in the [design guardrails](design-system/guardrails.md).
- **Breaking a rule:** a confirmed breach of an adopted or adapted rule blocks the merge. A rule is waived for the whole project only by an ADR cited here. A one-line waiver needs an `unslop-allow ID: reason` comment that the owner accepts. An agent never adds one to make a check pass.
- **Beyond the ADRs:** where a row goes further than an accepted ADR, the owner approved it with this document.

**Decision:** **Adopted** as written, **Adapted** to this project, or **N/A** (not applicable, with the reason).
**Check:** **Now** means it runs in `npm run check` or CI today. **At** names the task in the [Phase 0 plan](phase0_plan.md) or [implementation plan](implementation_plan.md) that must add the check. **Review** means a person or reviewing agent. The kit's pattern scanner for these rules is not added yet.

## Backend (`apps/api`, planned)
| ID | Rule | Decision | In this project | Check |
|---|---|---|---|---|
| BE-1 | Routes, business logic and data access are separate | Adapted | Fastify routes parse, call one service and shape the reply; services hold rules; repositories hold Kysely queries ([ADR-0019](decisions/ADR-0019-api-layers.md)) | At P0-5: import rules; review |
| BE-2 | Every outbound call has a timeout and handles errors | Adopted | PostgreSQL, Firebase token checks, object storage, PDF printing; also every call from the app and public page to the API | At P0-5 and each integration: test |
| BE-3 | Retried writes use idempotency keys | Adopted | Financial writes and sync batches; each queued item has its own ID ([ADR-0005](decisions/ADR-0005-api-contract.md)) | At P1-3b: E-SYNC |
| BE-4 | Retries are capped, with backoff and jitter, only when safe | Adapted | A failed retry never removes a queued item; it stays visible ([ADR-0008](decisions/ADR-0008-offline-sync.md)). The cap limits one attempt, not how long an item is kept | At P1-3b: E-SYNC; review |
| BE-5 | No query inside a loop | Adopted | Includes sync batches where one query can serve many items; each item still gets its own result | At each list route: query-count test |
| BE-6 | No `SELECT *` | Adopted | Name the columns in Kysely and SQL | At P0-5: scan; review |
| BE-7 | Every list is paginated with a server limit | Adopted | Cursor pagination ([ADR-0005](decisions/ADR-0005-api-contract.md)), including data sent to phones | At each list route: E-API |
| BE-8 | Related writes share one transaction | Adopted | The tenant transaction; the change and its audit row commit together; fund changes lock the fund ([ADR-0001](decisions/ADR-0001-tenancy-isolation.md), [ADR-0006](decisions/ADR-0006-data-model.md)) | At P0-9: E-AUD; P1-3a: E-FIN |
| BE-9 | Structured logs; no bare console output | Adopted | JSON with request ID, duration and error code; **no personal data** ([ADR-0015](decisions/ADR-0015-operations-backups.md), G8). No `print` in Dart | At P0-5: lint; P0-9: E-PRIV |
| BE-10 | Slow work runs outside the request | Adapted | A separate worker service is banned ([ADR-0004](decisions/ADR-0004-stack-and-boundaries.md)). Where PDFs are made, and so whether the server prints them at all, is open (CR-2) | At P3-2: decision, then test |

## APIs and data contracts
| ID | Rule | Decision | In this project | Check |
|---|---|---|---|---|
| API-1 | One source for contracts; clients are generated | Adopted | One committed OpenAPI file; generated Dart and TypeScript clients, never edited by hand. Generator not chosen | At P0-6: E-API (current files) |
| API-2 | Validate all input at the boundary | Adopted | Zod for bodies, queries, paths and the headers the API reads; the app also checks API replies it depends on | At P0-5 onward: E-API |
| API-3 | Correct status codes and one error shape | Adapted | The [ADR-0005](decisions/ADR-0005-api-contract.md) envelope: stable code, request ID, safe details. Each item in a sync batch also reports its own result | At P0-5: E-API |
| API-4 | No chains of client requests | Adopted | Aggregate on the server or request in parallel; matters on slow connections | Review |
| API-5 | Public endpoints are versioned | Adopted | `/api/v1`; changes within v1 only add; queued entries from supported old app versions are still accepted | At P0-6: contract test |
| API-6 | Unknown input fields are refused | Adopted | Rejected, not silently dropped. A field a supported old app sends stays accepted | At P0-5: E-API |
| API-7 | Replies use explicit response types | Adopted | Never return database rows; build each reply for the caller's role, so restricted fields are never sent (G4) | At P1-2a onward: E-PRIV |
| API-8 | UTC timestamps; money in whole minor units with a currency code | Adopted | UTC in storage and API; business date in `Asia/Kolkata`; money in integer paise. Each API amount carries `INR`, the only currency ([ADR-0007](decisions/ADR-0007-money-funds-approvals-time.md), amendment) | **Now:** floating-point money pattern in `apps` and `packages` (matches nothing yet); nothing checks the currency code. At P0-6: E-API; P0-9: E-FIN |
| API-9 | Size limits on requests and uploads | Adopted | Limits on JSON bodies, sync batches and bill photos. Values not chosen | At P0-5 and P2-3: test |
| API-10 | Failure replies are tested | Adopted | 400, 401, 403, 404 and 429 as they apply, plus another mosque's data | At each route: E-API, E-TEN, E-RBAC |

## Writing code
| ID | Rule | Decision | In this project | Check |
|---|---|---|---|---|
| CODE-1 | Strictest type checking | Adapted | TypeScript `strict` and `noUncheckedIndexedAccess`; no `any` or `@ts-ignore`. Dart: strict analyzer settings; no `dynamic` for app data. Exact settings unverified | At P0-5: compiler, Biome, Dart analyzer |
| CODE-2 | No early abstraction | Adopted | Clear, flat code named after mosque concepts from the [glossary](glossary.md) | Review |
| CODE-3 | Side effects stay at the edges | Adopted | Pass in clock, random IDs, network and storage, so money and date rules can be tested | Review |
| CODE-4 | The repository states its rules for AI agents | Adopted | `AGENTS.md` links this document. Folder and naming rules are added with the skeletons | **Now:** drift checks paths and commands in `AGENTS.md`, not naming rules. At P0-5: add them |
| CODE-5 | Stop at start-up on bad configuration | Adopted | API and public page validate every environment variable; the message names it without printing its value | At P0-5: test |
| CODE-6 | Exported functions state return types | Adopted | TypeScript and Dart public functions. Whether the tools can enforce it is unverified | At P0-5: lint if supported; review |
| CODE-7 | No unexplained values | Adopted | Name limits, statuses, roles and fund codes; money rules come from one place | Review; lint where supported |
| CODE-8 | Shallow functions | Adopted | Return early instead of nesting | Review; lint where supported |
| CODE-9 | Failure tests first | Adopted | Empty and boundary input, timeouts, retries, lost replies, concurrency. Database rules run on real PostgreSQL ([ADR-0014](decisions/ADR-0014-testing-evidence.md)) | Review of the test list |
| CODE-10 | No dead code | Adopted | No unused exports, commented-out code or orphan files. Generated files are exempt. Tool not chosen | At P0-5: lint; review |

## Interface (`apps/staff-web`, `apps/public-web`, planned; `apps/mobile` deferred)
The staff proof of concept is a React/Vite web app (`apps/staff-web`), so web tools apply to both `apps/staff-web` and `apps/public-web`. When `apps/mobile` (Flutter) is built later, web tools named by the kit are replaced there and the design scan **does not read Dart**.

| ID | Rule | Decision | In this project | Check |
|---|---|---|---|---|
| UI-1 | Values come from design tokens | Adopted | [Tokens](design-system/tokens.json) for the web (`apps/staff-web`, `apps/public-web`); a Flutter theme built from the same file later | **Now:** token check, and a web-code scan with no product code to read; it does not catch every raw value. At P0-6: token wiring; Flutter theme and Dart check later |
| UI-2 | Every loading, empty, error and sending state is designed | Adopted | Also offline, waiting, synced and needs attention | Review; screen captures with each screen |
| UI-3 | Meaningful controls | Adapted | Web: semantic HTML. Flutter: standard controls with correct semantics, not bare tap areas | At each screen: lint where supported; review |
| UI-4 | Keyboard and focus work | Adapted | Web: as stated. Flutter: focus order and screen-reader order; dialogs return focus | At each screen: test; review |
| UI-5 | WCAG AA contrast | Adapted | Light theme only ([ADR-0017](decisions/ADR-0017-design-direction.md), proposed); AA floor from [ADR-0010](decisions/ADR-0010-design-foundation.md) | **Now:** E-DS token pairs. At each screen: rendered check |
| UI-6 | Server data goes through one managed layer | Adapted | App: screens read the local database; only the sync layer calls the API for synced data. Online-only actions use one API client. Public page: Next.js server data loading; no fetching in `useEffect`. Libraries not chosen | At P0-5: import rules; review |
| UI-7 | Delay rapid repeated input | Adopted | Searches and other high-frequency input; never delay saving a money entry | Review |
| UI-8 | Light images and code | Adapted | Public page: sized, lazy images, split heavy routes, small Urdu font download. App: shrink bill photos before upload without losing readability | At P3-3 and P2-3: budget; review |
| UI-9 | No business rules in screens | Adopted | Rules live in the API; the app's early checks sit in plain functions, and the server decides | Review |
| UI-10 | Automated accessibility checks | Adapted | Web: lint and `axe-core`. Flutter: accessibility checks in widget tests (available checks unverified). Screen-reader use stays a manual gate check | At each interface: CI |

All visible text comes from translation files and layouts use start and end ([ADR-0009](decisions/ADR-0009-languages-direction.md)).

## Security
| ID | Rule | Decision | In this project | Check |
|---|---|---|---|---|
| SEC-1 | Sign-in and permission checks are central | Adopted | One shared Fastify layer verifies the token, membership and the permission matrix; routes declare the right they need ([ADR-0019](decisions/ADR-0019-api-layers.md)). Public routes are an explicit list | At P0-9: E-AUTH, E-RBAC on every route |
| SEC-2 | Data access denies by default | Adopted | Forced row-level security and a restricted database role; a separate public role ([ADR-0001](decisions/ADR-0001-tenancy-isolation.md)) | At P0-9: E-TEN |
| SEC-3 | No built-up query or command strings | Adopted | Kysely or bound parameters, also in raw SQL; no user input in shell commands | At P0-5: scan; review |
| SEC-4 | Secrets stay on the server | Adopted | Nothing secret in the app, the public page or `NEXT_PUBLIC_` variables. The phone never holds storage or database credentials | **Now:** key patterns in files and commit history, E-SEC. At P0-5: build output review |
| SEC-5 | Escape user content before showing it | Adopted | Web pages **and the HTML printed to PDF**: names and notes are escaped, and the PDF printer loads no outside address | At P3-2 and P3-3: test |
| SEC-6 | Security headers and limited cross-origin access | Adopted | CSP, HSTS, `nosniff`; only known web origins | At P4-2: test |
| SEC-7 | Rate limits | Adopted | Per user and address on the API; stricter on costly routes. SMS code limits sit in Firebase and are unverified | At P0-5: E-API; P4-4: SMS limits |
| SEC-8 | Safe session cookies | N/A | Staff use a token with the API; the public page has no sign-in. If a cookie session is ever added, adopt this rule first | Review of any new cookie |
| SEC-9 | Check uploads by content | Adopted | Bill photos: check the file's content and size; keep in private object storage | At P2-3: test |
| SEC-10 | Check every new package | Adopted | npm and Dart packages: confirm the exact name, source, maintenance and licence; pin through the lockfile; state it in the pull request | Review; **now:** E-TOOL covers only the CI lockfile install. Banned packages: drift |

## Delivery and repository
| ID | Rule | Decision | In this project | Check |
|---|---|---|---|---|
| CI-1 | Merges require passing checks | Adapted | GitHub does not block merges: `main` is unprotected by the owner's choice ([ADR-0013](decisions/ADR-0013-branching-release.md)). The owner merges only when checks pass | **Now:** CI runs `npm run check`. Missing: type check, accessibility lint, product tests, build |
| CI-2 | Scan for secrets | Adopted | Before push and in CI | **Now:** local push guard where on, `secret-scan` job, drift. GitHub secret scanning read as on, 2026-11-30 |
| CI-3 | Audit dependencies | Adopted | Fail CI on high and critical findings | **Not set up.** At P0-5: CI step |
| CI-4 | Install exactly from the lockfile | Adopted | pnpm in CI and deploys; the same for the Dart lockfile | **Now:** E-TOOL (pnpm in CI). At P0-5: Dart |
| CI-5 | Migrations do not break rollback | Adopted | Forward-only SQL ([ADR-0006](decisions/ADR-0006-data-model.md)), added in steps (expand, move, remove) so the previous API release still works | At P0-9: migration test; review |
| CI-6 | Preview environment for each pull request | N/A | One server and no preview host ([ADR-0012](decisions/ADR-0012-secrets-environments-deployment.md)); staging comes before the pilot | None |
| CI-7 | Small pull requests | Adopted | One task each; split large AI-written changes | **Now:** branch-policy checks area boundaries, not size. Review |
| CI-8 | End-to-end smoke tests | Adapted | Sign-in, record *chanda* offline and sync, voucher approval, publish a month. There are no online payments | Added with each flow; all before release at P4-7 |
| CI-9 | Performance budgets | Adopted | Public page and font weight; app size and start time on a low-cost phone. Numbers not chosen | At P3-3 and P4-7 |
| CI-10 | Repeatable, reversible releases | Adopted | Owner deploys a tagged release; written rollback and a health check afterwards | At P4-2 and P4-3: checklist |

## Open decisions
Owner decides.

| ID | Question | Options | Recommended |
|---|---|---|---|
| CR-2 | Where is the PDF made? | Phone: Android prints a web page to PDF, which amends [ADR-0004](decisions/ADR-0004-stack-and-boundaries.md). Server: inside the API, one at a time with a time limit, or a separate worker | Decide after task P0-7 tries the phone first, with the pass conditions in the ADR-0004 amendment (owner, 2026-12-01) |

**Answered by the owner on 2026-12-01:** CR-1, layers with one shared permission check ([ADR-0019](decisions/ADR-0019-api-layers.md)). CR-3, each API amount carries a currency code ([ADR-0007](decisions/ADR-0007-money-funds-approvals-time.md), amendment).
