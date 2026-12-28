# System memory

Purpose: short record of decisions and lessons, newest first.
Status: started 2026-11-30.

- **2026-12-01:** code rules written and approved by the owner; where PDFs are made (CR-2) is open until P0-7 tries the phone first (ADR-0004 amendment). The owner chose API layers with one permission check (ADR-0019) and a currency code on API amounts (ADR-0007 amendment). The kit's pattern scanner for them is not added yet.
- **2026-11-30, P0-1:** the owner chose Biome (ADR-0018). Node 26 shows test results with `ℹ` lines instead of `#` lines. Missing: the code rules document that the bootstrap should have written; write it before app code.
- **2026-11-30:** Gate 5 passed with `main` unprotected, by the owner's choice. The bootstrap is complete.
- **2026-11-30, hub page:** moved to the kit's newer page for the Design tab. For the kit: it read database query results with `snap.forEach`; the documented result has `docs`.
- **2026-12-15, design direction:** the owner supplied a light-first UI kit and asked for a simple, minimalist redesign. Proposed in ADR-0022 (warm sand and gold; gold as fill only, dark gold for text; body stays 16px; Plus Jakarta Sans). Boards await the owner's review; the apps still use the 2026-11-30 look until a separate pull request applies it.
- **2026-12-15, sign-in and registration:** the owner approved a design where a president registers a masjid (pending until the owner verifies documents by hand), sets members' roles in invites and sends them by WhatsApp or SMS from their own phone; phone sign-in only, no Google, no Firestore. Proposed in ADR-0023.
- **2026-11-30, design system:** the owner chose Masjid Green, light only (ADR-0017, proposed), and logo concept B. The owner approved the boards and the Urdu size fixes. The template's reverse logo tile needed a fix for a light-only system.
- **2026-11-30, Gate 5 retrospective:** slowed by: the kit's branch policy assumes more branch tiers. Caught: no commit identity was set; it is now the GitHub no-reply address. For the kit: offer a single-branch policy and scan commit history for author addresses.
- **2026-11-30, Gate 4 retrospective:** slowed by: nothing major. Caught: the kit's secret scan skipped uncommitted files, so it would have scanned nothing before a first push; one test changed the wrong line of an ADR. For the kit: scan untracked files; adapt the branch policy for the single-branch model.
- **2026-11-30:** Gate 3 passed. The owner keeps the repository public (ADR-0013 amendment). Fund list and set-up rules decided (ADR-0007 amendment).
- **2026-11-30:** Gate 2 passed; ADR-0001 to ADR-0016 accepted. Welfare approval, paid-voucher timing, small-voucher approval, receipts, Hijri dates and storage choice answered (ADR-0003, ADR-0007, ADR-0015). Writing the documents exposed an undecided fund list (OD-7.5).
- **2026-11-28:** Gate 1 passed. PostgreSQL kept; Firebase used for sign-in only, with US processing of staff sign-in data accepted (ADR-0002).
- **Lesson:** "SMS sign-in" was first thought to require a Firebase database; it does not.
