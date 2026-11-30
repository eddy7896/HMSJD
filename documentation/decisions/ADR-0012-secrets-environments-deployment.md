# ADR-0012: Environments, secrets and deployment

- **Status:** Accepted (2026-11-30, owner, Gate 2)
- **Plan / module:** Phase 0 local stack, Phase 4 deployment
- **Builds on:** ADR-0004
- **Origin:** Decided by the owner (Docker on a Hostinger Mumbai VPS); details proposed by the assistant

## Context
The VPS location is the owner's statement. Its size, operating system and other uses are unknown. A single server is a single point of failure.

## Decision
1. Environments are local and production. A staging environment is added before the pilot on separate containers, database and secrets.
2. Production runs with Docker Compose: Caddy, API, public page, PostgreSQL.
3. Only the HTTPS and SSH ports are open, plus HTTP for redirect and certificates. PostgreSQL has no public port. SSH uses keys only.
4. Secrets are never in the repository. It holds `.env.example` with names only. Production values live on the server with restricted permissions, with a second copy in the owner's password manager.
5. The backup encryption key is also kept off the server.
6. The owner deploys by hand from a tagged release. Nothing deploys automatically.

## Alternatives considered
- **Managed database:** less to run, but the owner chose a VPS. Revisit if running it becomes a burden.
- **Staging from the start:** nothing to stage yet.

## Consequences
- The owner needs a domain name and handles operating system updates.

## Enforcement
| Rule | Check |
|---|---|
| No secrets committed | Secret scan |
| Database port not published | Compose file check |

## Open decisions
None.

## Status of the work
Not built. The VPS has not been inspected.
