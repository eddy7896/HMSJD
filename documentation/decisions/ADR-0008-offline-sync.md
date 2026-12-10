# ADR-0008: Offline recording and sync

- **Status:** Accepted (2026-11-30, owner, Gate 2)
- **Plan / module:** Phase 1 onward
- **Builds on:** ADR-0005, ADR-0006
- **Origin:** Decided by the owner (behaviour); mechanism proposed by the assistant

## Context
Mosque staff may work with no connection. Unsynced entries exist only on one phone. Encrypted storage on low-cost phones is unverified.

## Decision
1. The server is the source of truth. The phone saves first, then sends.
2. The local database is encrypted; its key is protected by Android's key storage (unverified until the spike). App data is excluded from phone cloud backups.
3. A queued item leaves the queue only after the server confirms it.
4. A batch returns a result for each item. Dependent items are sent in order; one failure does not discard others.
5. Rejected items stay visible with a reason. Every item shows waiting, synced or needs attention.
6. Offline: households, *chanda*, cash counts, vouchers with photos. Online only: approvals, role changes, report publication.
7. Separate money entries are both kept; likely duplicates are flagged, never merged automatically.
8. A household edit based on an old version is returned for a person to choose.
9. Sign-out or account switch with unsent items is blocked until they sync or the user confirms losing them. One account never sees another's queue.
10. A queued item from someone who has since lost the right to create it is not posted. It is held for the president to review.
11. The server records both the phone's time and its own receipt time, and does not trust the phone's clock.

## Alternatives considered
- **A third-party sync service:** another party holding data, and it bypasses our gateway rules.
- **Last write wins:** silently loses changes.

## Consequences
- A lost or reset phone loses unsent entries. The app shows how many are unsent and how old.
- Upload of bill photos must survive interruption.

## Enforcement
| Rule | Check |
|---|---|
| Retry after a lost response records once | Test |
| Interrupted sync loses nothing | Test with forced failures |

## Open decisions
None.

## Status of the work
Not built.

## Amendment (2026-12-10): browser storage for the proof of concept ([ADR-0020](ADR-0020-staff-web-first.md))
For `apps/staff-web`, offline records and bill photos are stored in the browser's database (requesting persistent storage) and encrypted with a key unlocked by an app PIN. All queue, batch, conflict, and visibility rules (items 1 and 3–11) remain unchanged; SQLCipher and Android keystore unlock wait for `apps/mobile` (Flutter).
