# Product rules (single source of truth)

Purpose: what the first release does, as numbered testable rules.
Status: written 2026-11-30. Nothing is built.

Tags: `[ADR-nnnn]` decided; `[GUARD]` guardrail; `[DESIGN]` the assistant's proposal, awaiting the owner's review; `[ASSUMED]` not confirmed by the owner.

## Accounts and roles
- **A-1** Staff sign in with a phone one-time code. Households and the public have no accounts. [ADR-0002]
- **A-2** A president invites members by phone number. [ADR-0002]
- **A-3** The platform admin sets up a mosque and its first president with a command-line tool. [ADR-0003]
- **A-4** Rights follow the role matrix; anything not listed is denied. [ADR-0003] [GUARD]
- **A-5** One user may belong to more than one mosque and sees one at a time. [ADR-0001]
- **A-6** After sign-in the app unlocks offline with an app PIN in the `apps/staff-web` proof of concept, or with the screen lock or an app PIN in Flutter. [ADR-0002, ADR-0020]

## Households and *chanda*
- **H-1** A household has head of family, lane, house or landmark, and optional phone, pledge and welfare flag. No ID numbers. [ADR-0011] [GUARD]
- **H-2** The treasurer enters households lane by lane. [ADR-0003]
- **H-3** A household is deactivated, not deleted. [ADR-0006]
- **H-4** The treasurer records a *chanda* payment against a household and a fund. [ADR-0007]
- **H-5** A mosque has a default monthly *chanda*; a household pledge may differ. [ADR-0007]
- **H-6** A household can be given a shareable receipt; its number appears after sync. [ADR-0007]

## Funds and ledger
- **F-1** Money is INR in integer paise. [ADR-0007] [GUARD]
- **F-2** Every entry has one fund. [ADR-0007]
- **F-3** Entries are never edited or deleted. A correction is a reversal plus a new entry, with reasons; an entry is reversed at most once. [ADR-0006] [GUARD]
- **F-4** The treasurer makes corrections. Reversing a cash count, an approved voucher or a transfer also needs the approval of the president or a vice president; other corrections need none. All show in the ledger and audit trail. [ADR-0007]
- **F-5** Zakat, Sadaqat, Fitr and Imdad each have their own balance and never transfer out. [ADR-0007] [GUARD]
- **F-6** The funds are General, Property income, Capital, Zakat, Sadaqat, Fitr and Imdad. Only General and Property income transfer out, to each other. [ADR-0007]
- **F-7** A transfer between unrestricted funds needs two approvals, never from its creator, and shows in reports. [ADR-0007]
- **F-8** A write that would make a fund negative is refused. A synced offline payment already made is kept, flagged and sent for committee review. [ADR-0007]
- **F-9** Each fund has an opening balance, never edited afterwards. [ADR-0006]
- **F-10** The treasurer enters opening balances and the president or a vice president approves them. [ADR-0007]

## Cash counts
- **C-1** The treasurer records a Jummah or *golak* count by denomination; the total is calculated. [ADR-0007]
- **C-2** The recorder and two witnesses are three different people. A witness without an account gives a name and on-screen signature. Works offline. [ADR-0007] [GUARD]

## Vouchers and approvals
- **V-1** A voucher has a category, fund, payee, payment mode and bill photo. [ADR-0007] The optional project link is later. [ADR-0007]
- **V-2** Nobody approves their own voucher. [ADR-0007] [GUARD]
- **V-3** At or below the mosque's threshold: one approval. Above it: two different people. Default threshold ₹5,000. [ADR-0007]
- **V-4** The president changes the threshold; the change is audited and does not alter existing vouchers. [ADR-0007]
- **V-5** A paid voucher reduces the fund at once and shows "awaiting approval". An unpaid one reduces it when marked paid. [ADR-0007]
- **V-6** A rejected paid voucher stays in the ledger, flagged, until returned money is recorded. [ADR-0007]
- **V-7** Changing a voucher cancels its approvals. [ADR-0007]
- **V-8** A committee approver of a welfare voucher sees amount, fund and a listed purpose only. [ADR-0003] [GUARD]

## Reports and public page
- **R-1** A monthly report shows inflows and outflows by category and closing balances per fund. [ADR-0007]
- **R-2** It exports as a printable A4 page in English and Urdu; creating it needs a connection. [ADR-0004]
- **R-3** The president or a vice president approves and publishes. A month with a voucher awaiting approval cannot be published. [ADR-0007]
- **R-4** A published report is frozen. A late entry leads to a new, marked, approved revision; old versions are kept. [ADR-0007]
- **R-5** Rejected paid vouchers not yet returned are counted in outflows, because the money has left. [ADR-0007]
- **R-6** Public output has totals only, no names and no voucher free text. Welfare funds are one combined line unless the president confirms separate lines identify nobody. [ADR-0011] [GUARD]
- **R-7** There is no public receipt search. [ADR-0007]

## Offline and sync
- **S-1** Households, *chanda*, cash counts and vouchers can be recorded offline. Approvals, role changes and publication need a connection. [ADR-0008]
- **S-2** A retry never records twice. [ADR-0005] [GUARD]
- **S-3** Each item shows waiting, synced or needs attention. A rejected item stays visible with its reason. [ADR-0008] [GUARD]
- **S-4** Separate money entries are both kept; likely duplicates are flagged. Clashing household edits are resolved by a person. [ADR-0008]

## Languages, dates and access
- **L-1** English and Urdu, chosen by each user; Urdu right to left in Nastaliq. [ADR-0009]
- **L-2** Hijri dates show beside standard dates; accounts use calendar months and an April to March year. The Hijri method is not chosen. [ADR-0007]
- **L-3** Android Chrome for the `apps/staff-web` proof of concept (Android 8 or newer for the later Flutter app); accessibility floor as in [ADR-0010](decisions/ADR-0010-design-foundation.md). [ADR-0010, ADR-0020]
