# System context

Purpose: what Hamari Masjid is, for whom, and the ideas that shape it.
Status: written 2026-11-30. Nothing is built.

## What it is
Hamari Masjid (ہماری مسجد, "Our Mosque", a working name) helps a mosque move from the paper *khata* to separate fund accounts that work offline, and shows the public an approved monthly summary. The confirmed scope is in [project_brief.md](project_brief.md).

## Actors
Treasurer, president (*sadr* or *mutawalli*), committee member, congregant or donor (public reader in the first release), platform admin. Households and beneficiaries are people recorded in the system; they have no account.

## Ideas that shape everything
1. **Money records can be trusted:** append-only, one fund each, recorded once.
2. **One gateway:** only the API reaches data.
3. **Each mosque is walled off:** its private data stays its own.
4. **Offline first for recording:** save on the phone, send later, never drop silently.
5. **Local usefulness before oversight:** a mosque must benefit before any higher tier is built.

## Long-term direction (not in the first release, not designed)
From the owner's original description, supplied 2026-11-28:

| Level | Scope |
|---|---|
| 1 | Single mosque or madrasa: ledger, *chanda*, cash counts, vouchers, notice-board summary, proof of work |
| 2 | Tehsil cluster: benchmarks, bulk procurement, welfare de-duplication |
| 3 and 4 | District and UT or State Auqaf board: asset registry, shop leases and rent increases, auction (*Boli*) oversight, standard reporting |
| 5 | National: statutory reporting, portal exports, anomaly detection |

- **Data tiers:** private personal and faith-sensitive data; operational ledger; public totals and proof of work; statutory assets shared upward.
- **Other later ideas:** online donations (split gateway or direct UPI), optional tips and campaign fees, OCR of paper registers, QR self-registration, project cards, other faiths and white-label use through configuration.
- The core stays free for local mosques.
- Statutory portals, laws and payment rules named in the original description are **unverified**.

## What it is not (first release)
Not a payment service, not a full accounting or tax system, not a government reporting tool. See the out-of-scope list in the brief.
