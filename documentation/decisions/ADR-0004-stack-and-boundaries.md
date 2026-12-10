# ADR-0004: Stack and boundaries

- **Status:** Accepted (2026-11-30, owner, Gate 2)
- **Plan / module:** Phase 0 foundation
- **Builds on:** ADR-0001, ADR-0002
- **Origin:** Decided by the owner (Flutter, Fastify, PostgreSQL, Next.js, one repository, Docker on a VPS); other choices proposed by the assistant

## Context
One person builds and runs the system. Fewer moving parts matter. Checked on this machine 2026-11-28: Node 20.20.2, pnpm 12.18.0, Flutter 3.47.5, Dart 3.13.4, Docker 29.9.3; no `psql`; `java` found no runtime. The [Node release table](https://nodejs.org/en/about/releases/) lists Node 20 as end-of-life. Latest versions in the npm registry: fastify 5.12.8, next 16.4.6, firebase-admin 14.5.1, kysely 0.29.9, zod 4.6.7. Compatibility between them is unverified. [Flutter's platform page](https://docs.flutter.dev/reference/supported-platforms) puts the current Android floor below Android 8; the installed version's floor is unverified.

## Decision
| Part (planned) | Purpose | Used by | Stack | Rejected alternative |
|---|---|---|---|---|
| `apps/mobile` | Daily mosque work, offline | Staff | Flutter, minimum Android 8 | React Native: owner chose Flutter |
| `apps/api` | All rules and data access, setup command, PDF reports | Both clients | Node 26 LTS, TypeScript, Fastify | Express: owner chose Fastify |
| `apps/public-web` | Published monthly reports | Public | Next.js | Pages served by the API: owner chose Next.js |
| `packages/contracts` | API description and generated clients | All apps | OpenAPI | Hand-written clients: they drift |
| `packages/permissions` | Role matrix | API | TypeScript | Checks inside routes: they drift |
| Database | Records | API only | PostgreSQL, SQL migrations, Kysely | Firestore: isolation would rest on API code alone |
| Validation | Input checks | API | Zod | Hand-written checks |
| Reports | A4 PDF in English and Urdu | API | HTML printed by headless Chromium | PDF built on the phone: Nastaliq shaping risk (unverified) |
| Phone storage | Encrypted local database | Mobile | Drift with SQLCipher (unverified, spike first) | Unencrypted SQLite |
| Entry point | HTTPS and routing | Internet | Caddy | Nginx: more manual certificate setup |

Boundaries:
1. Clients call only `/api/v1`. Only `apps/api` connects to the database or holds storage credentials.
2. Business rules live in the API. The phone repeats some for early feedback; the server decides.
3. Nothing sent by a client is trusted: identity, role, balances, approval state and totals are derived on the server.
4. `apps/public-web` reads only public API routes.
5. Banned: Firestore, Realtime Database, any database SDK in a client, microservices, a separate worker service, floating point for money.
6. Anything crossing these boundaries needs a new ADR.

```mermaid
flowchart LR
  subgraph Phone
    M[Staff app] --- L[(Encrypted local database and queue)]
  end
  B[Public browser]
  F[Firebase Auth, US]
  subgraph VPS[Hostinger VPS, Mumbai]
    C[Caddy] --> W[Public page]
    C --> A[API]
    W --> A
    A --> D[(PostgreSQL)]
  end
  O[(Private object storage in India: bill photos, backups)]
  M -->|SMS sign-in| F
  M -->|HTTPS| C
  B -->|HTTPS| C
  A -->|verify token| F
  A --> O
  D -->|backups| O
```

Main request, an entry recorded offline:
```mermaid
sequenceDiagram
  participant U as Treasurer
  participant M as Staff app
  participant A as API
  participant D as PostgreSQL
  U->>M: Record chanda
  M->>M: Save entry and queue it, show "waiting"
  M->>A: Batch with token and idempotency key
  A->>A: Verify token, membership, permission, input
  A->>D: Transaction: set mosque, check key and fund, write entry and audit row
  D-->>A: Committed
  A-->>M: Result per item
  M->>M: Show "synced" or "needs attention"
```

## Alternatives considered
Listed in the table.

## Consequences
- Two languages (Dart, TypeScript) for one person.
- Printing the A4 summary needs a connection. A saved PDF can be reprinted offline.
- Chromium makes the API container larger; its memory fit on the VPS is unverified (VPS size unknown).
- Owner installs Node 26. A Java development kit for Android builds may be needed (unverified).

## Enforcement
| Rule | Check |
|---|---|
| No database or banned SDK in clients | Drift rule |
| Banned dependencies absent | Drift rule |
| Generated clients are current | Contract test |

## Open decisions
None.

## Status of the work
Not built. No code exists.

## Amendment (2026-12-01): test PDF making on the phone first
Decided by the owner. The decision above (the API makes PDFs) stays in force until the trial is done. Task P0-7 first tries printing a web page to PDF with Android's WebView on a low-cost phone.

The trial passes only if all of these hold (proposed by the assistant with the question):
1. A person who reads Urdu confirms the Urdu is correct.
2. The A4 layout works across more than one page, including on paper.
3. Staff can save and share the file easily.

## Amendment (2026-12-10): staff web app first ([ADR-0020](ADR-0020-staff-web-first.md))
Decided by the owner. `apps/staff-web` (React, built with Vite, installable PWA) is added for the first-release proof of concept, and `apps/mobile` (Flutter) is deferred until after M5. `apps/staff-web` obeys all client boundaries (`no database SDK`, calls only `/api/v1`, separate from `apps/public-web`). The PDF trial runs in the browser first; if it fails, the API makes the PDF.
4. The owner accepts having no page numbers.

If it passes, a further amendment moves PDF making to the phone, with totals still taken from the server's approved report. If it fails, the API makes the PDF. [Android's guide](https://developer.android.com/training/printing/html-docs), read 2026-12-01, lists no headers, footers, page numbers or page ranges, and no CSS landscape setting. It does not describe saving straight to a file.
