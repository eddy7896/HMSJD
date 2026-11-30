# ADR-0011: Privacy and data protection

- **Status:** Accepted (2026-11-30, owner, Gate 2)
- **Plan / module:** All phases, lawyer review before real data
- **Builds on:** ADR-0001, ADR-0003
- **Origin:** Decided by the owner (minimisation, location, public totals); details proposed by the assistant

## Context
The data can reveal faith, giving and welfare need. Every legal point here is **unverified until the owner's lawyer confirms it**, including duties under India's data protection law.

## Decision
| Class | Examples | Who may see it |
|---|---|---|
| Private | Households, payment history, beneficiaries, witness signatures | ADR-0003 matrix |
| Ledger | Entries, vouchers, bill photos | Committee, with identity restrictions |
| Public | Approved monthly totals | Everyone |

1. Collect only the household fields in the brief. No Aadhaar or other ID numbers. Beneficiaries: a name and the minimum needed for the voucher.
2. Free-text notes warn against ID numbers and health detail. Bill photos can still contain them.
3. Public reports are built from totals only, with no free text from vouchers. Welfare funds are combined into one public line unless the president confirms that separate lines identify nobody.
4. Logs, crash reports and the Project Hub contain no personal data.
5. All data and backups stay in India, except staff sign-in data in Firebase Authentication.
6. Only made-up data is used until the lawyer's review is recorded.
7. No analytics or advertising SDK.
8. No automatic deletion until retention periods are decided; a request to erase is handled by removing personal fields while keeping money records, if the lawyer confirms that is lawful.

## Alternatives considered
- **A minimum-count rule only for welfare lines:** counts alone may not prevent identification in a small neighbourhood.

## Consequences
- The lawyer must cover consent, retention, erasure, processors (Firebase, host, storage), breach notice and the US transfer.

## Enforcement
| Rule | Check |
|---|---|
| Public responses contain only listed fields | Test |
| No analytics SDK | Drift rule |
| Lawyer review before real data | Phase gate, review only |

## Open decisions
| ID | Question | Options | Recommended |
|---|---|---|---|
| OD-11.1 | Retention and erasure periods | Set by the lawyer | Decide before the pilot |

## Status of the work
Not built.
