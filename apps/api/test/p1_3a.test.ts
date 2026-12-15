import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.ts';
import { InMemoryLedgerStore } from '../src/repositories/ledgerRepository.ts';

const MOSQUE_A = '11111111-1111-4111-8111-111111111111';
const HOUSEHOLD_1 = '33333333-3333-4333-8333-333333333333';

test('E-FIN / E-RBAC / E-AUD: opening balance proposed, idempotent chanda, negative balance guard, reversal once, committee redaction', async () => {
  const ledgerStore = new InMemoryLedgerStore();
  const app = await buildApp({
    nodeEnv: 'test',
    allowTestTokens: true,
    ledgerStore,
    lookupMembership: async (uid, institutionId) => {
      if (institutionId !== MOSQUE_A) return null;
      if (uid === 'treas-a') {
        return {
          institutionId: MOSQUE_A,
          appUserId: 'u-treas-a',
          role: 'treasurer',
          canApproveVouchers: false,
          active: true,
        };
      }
      if (uid === 'comm-a') {
        return {
          institutionId: MOSQUE_A,
          appUserId: 'u-comm-a',
          role: 'committee',
          canApproveVouchers: false,
          active: true,
        };
      }
      return null;
    },
  });

  try {
    // 1. 7 funds exist (2 unrestricted, 5 restricted)
    const fundsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/funds',
      headers: { authorization: 'Bearer test:treas-a', 'x-institution-id': MOSQUE_A },
    });
    assert.equal(fundsRes.statusCode, 200);
    assert.equal(fundsRes.json().funds.length, 7);

    // 2. Opening balance is proposed; a second open proposal for the same fund is refused with 409
    const open1 = await app.inject({
      method: 'POST',
      url: '/api/v1/funds/zakat/opening-balance',
      headers: { authorization: 'Bearer test:treas-a', 'x-institution-id': MOSQUE_A },
      payload: { openingBalancePaise: 100000 },
    });
    assert.equal(open1.statusCode, 202, 'proposed only; the president approves it (F-10)');

    const open2 = await app.inject({
      method: 'POST',
      url: '/api/v1/funds/zakat/opening-balance',
      headers: { authorization: 'Bearer test:treas-a', 'x-institution-id': MOSQUE_A },
      payload: { openingBalancePaise: 200000 },
    });
    assert.equal(open2.statusCode, 409);

    // 3. Idempotent chanda recording (missing key -> 400; same key+body -> same entry; different body -> 409)
    const noKey = await app.inject({
      method: 'POST',
      url: '/api/v1/ledger/entries',
      headers: { authorization: 'Bearer test:treas-a', 'x-institution-id': MOSQUE_A },
      payload: { fundCode: 'general', entryKind: 'chanda', amountPaise: 50000, businessDate: '2026-12-10' },
    });
    assert.equal(noKey.statusCode, 400);

    const chandaPayload = {
      fundCode: 'general',
      entryKind: 'chanda',
      amountPaise: 50000,
      businessDate: '2026-12-10',
      householdId: HOUSEHOLD_1,
    };
    const rec1 = await app.inject({
      method: 'POST',
      url: '/api/v1/ledger/entries',
      headers: {
        authorization: 'Bearer test:treas-a',
        'x-institution-id': MOSQUE_A,
        'idempotency-key': 'idem-chanda-1',
      },
      payload: chandaPayload,
    });
    assert.equal(rec1.statusCode, 201);
    const entry1 = rec1.json().entry;
    assert.ok(entry1.receiptNumber?.startsWith('HMSJD-202612-'));

    const recRetry = await app.inject({
      method: 'POST',
      url: '/api/v1/ledger/entries',
      headers: {
        authorization: 'Bearer test:treas-a',
        'x-institution-id': MOSQUE_A,
        'idempotency-key': 'idem-chanda-1',
      },
      payload: chandaPayload,
    });
    assert.equal(recRetry.statusCode, 201);
    assert.equal(recRetry.json().entry.id, entry1.id);

    const recConflict = await app.inject({
      method: 'POST',
      url: '/api/v1/ledger/entries',
      headers: {
        authorization: 'Bearer test:treas-a',
        'x-institution-id': MOSQUE_A,
        'idempotency-key': 'idem-chanda-1',
      },
      payload: { ...chandaPayload, amountPaise: 60000 },
    });
    assert.equal(recConflict.statusCode, 409);

    // 4. Negative balance guard
    const overdraw = await app.inject({
      method: 'POST',
      url: '/api/v1/ledger/entries',
      headers: {
        authorization: 'Bearer test:treas-a',
        'x-institution-id': MOSQUE_A,
        'idempotency-key': 'idem-overdraw',
      },
      payload: { fundCode: 'general', entryKind: 'voucher', amountPaise: -999999, businessDate: '2026-12-10' },
    });
    assert.equal(overdraw.statusCode, 409);
    assert.equal(overdraw.json().code, 'NEGATIVE_BALANCE');

    // 5. Reversal works once, second reversal fails
    const rev1 = await app.inject({
      method: 'POST',
      url: `/api/v1/ledger/entries/${entry1.id}/reverse`,
      headers: {
        authorization: 'Bearer test:treas-a',
        'x-institution-id': MOSQUE_A,
        'idempotency-key': 'idem-rev-1',
      },
      payload: { reason: 'Wrong household selected', businessDate: '2026-12-10' },
    });
    assert.equal(rev1.statusCode, 201);
    assert.equal(rev1.json().entry.amountPaise, -50000);

    const rev2 = await app.inject({
      method: 'POST',
      url: `/api/v1/ledger/entries/${entry1.id}/reverse`,
      headers: {
        authorization: 'Bearer test:treas-a',
        'x-institution-id': MOSQUE_A,
        'idempotency-key': 'idem-rev-2',
      },
      payload: { reason: 'Duplicate reversal attempt', businessDate: '2026-12-10' },
    });
    assert.equal(rev2.statusCode, 409);

    // 6. Committee sees ledger with householdId and beneficiaryName redacted
    const commLedger = await app.inject({
      method: 'GET',
      url: '/api/v1/ledger',
      headers: { authorization: 'Bearer test:comm-a', 'x-institution-id': MOSQUE_A },
    });
    assert.equal(commLedger.statusCode, 200);
    for (const row of commLedger.json().entries) {
      assert.equal(row.householdId, null);
      assert.equal(row.beneficiaryName, null);
    }
  } finally {
    await app.close();
  }
});
