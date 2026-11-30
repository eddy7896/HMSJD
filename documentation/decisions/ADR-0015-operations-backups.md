# ADR-0015: Operations, backups and restore

- **Status:** Accepted (2026-11-30, owner, Gate 2)
- **Plan / module:** Before any real data
- **Builds on:** ADR-0012
- **Origin:** Decided by the owner (targets); mechanism proposed by the assistant

## Context
Targets: lose at most 1 hour of server data and restore within 1 day. A dump taken once an hour can exceed 1 hour of loss once dump and upload time are added. Storage vendor features, prices and regions are unverified.

## Decision
1. PostgreSQL ships its change log off the server at least every 15 minutes, plus a daily full backup. The tool is chosen after checking its current documentation.
2. Backups are encrypted and stored in India, with an account separate from the VPS and protection against deletion by the server's own credentials.
3. Bill photos go to private, versioned object storage in India, in a separate area from database backups, with deletion protection.
4. A restore to a clean machine is tested monthly and before the pilot, with the time recorded.
5. A failed or late backup alerts the owner. So does the service being down, checked from outside the server.
6. Logs are structured, carry a request ID and contain no personal data.
7. A short incident runbook exists before the pilot.

## Alternatives considered
- **Hourly full dumps only:** does not reliably meet the target.
- **Photos on the VPS disk:** lost with the server unless separately copied.

## Consequences
- One person is the only operator; there is no cover when they are away.

## Enforcement
| Rule | Check |
|---|---|
| Restore works within the target | Monthly drill record |
| Backup age | Alert |

## Open decisions
None. OD-15.1 answered by the owner on 2026-11-30: AWS S3 in the Mumbai region, **after** its price, region and features are checked against AWS documentation. The check is not done; a failed check reopens this decision. The owner needs an AWS account before the pilot.

## Status of the work
Not built.
