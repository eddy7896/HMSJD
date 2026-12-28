import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.ts';
import { InMemoryMemberStore } from '../src/repositories/memberRepository.ts';
import { InMemoryLedgerStore } from '../src/repositories/ledgerRepository.ts';
import { InMemoryReportStore } from '../src/repositories/reportRepository.ts';

const MOSQUE_A = '11111111-1111-4111-8111-111111111111';
const HOUSEHOLD_1 = '33333333-3333-4333-8333-333333333333';

test('E-REP / E-RBAC / E-AUD: president publishes frozen monthly report, revisions increment, public output holds totals only', async () => {
  const ledgerStore = new InMemoryLedgerStore();
  const reportStore = new InMemoryReportStore();

  const memberStore = new InMemoryMemberStore();
  memberStore.institutions.set(MOSQUE_A, {
    id: MOSQUE_A,
    name: 'Masjid Noor',
    adminUnitId: null,
    status: 'verified',
    statusReason: null,
  });
  const app = await buildApp({
    nodeEnv: 'test',
    allowTestTokens: true,
    ledgerStore,
    reportStore,
    memberStore,
    lookupMembership: async (uid, institutionId) => {
      if (institutionId !== MOSQUE_A) return null;
      if (uid === 'treas-a') {
        return {
          institutionId: MOSQUE_A,
          appUserId: 'u-treas',
          role: 'treasurer',
          canApproveVouchers: false,
          active: true,
        };
      }
      if (uid === 'pres-a') {
        return {
          institutionId: MOSQUE_A,
          appUserId: 'u-pres',
          role: 'president',
          canApproveVouchers: true,
          active: true,
        };
      }
      return null;
    },
  });

  try {
    // 1. Treasurer records a chanda entry with householdId (private!)
    await app.inject({
      method: 'POST',
      url: '/api/v1/ledger/entries',
      headers: {
        authorization: 'Bearer test:treas-a',
        'x-institution-id': MOSQUE_A,
        'idempotency-key': 'idem-rep-chanda-1',
      },
      payload: {
        fundCode: 'general',
        entryKind: 'chanda',
        amountPaise: 100_000,
        businessDate: '2026-12-05',
        householdId: HOUSEHOLD_1,
      },
    });

    // 2. Treasurer cannot publish (403)
    const treasPub = await app.inject({
      method: 'POST',
      url: '/api/v1/reports/2026-12/publish',
      headers: { authorization: 'Bearer test:treas-a', 'x-institution-id': MOSQUE_A },
      payload: { institutionName: 'Masjid Noor' },
    });
    assert.equal(treasPub.statusCode, 403);

    // 3. Cannot publish while a voucher awaits approval (409)
    const blockedPub = await app.inject({
      method: 'POST',
      url: '/api/v1/reports/2026-12/publish',
      headers: { authorization: 'Bearer test:pres-a', 'x-institution-id': MOSQUE_A },
      payload: { institutionName: 'Masjid Noor', hasAwaitingVouchers: true },
    });
    assert.equal(blockedPub.statusCode, 409);

    // 4. President publishes revision 1
    const pub1 = await app.inject({
      method: 'POST',
      url: '/api/v1/reports/2026-12/publish',
      headers: { authorization: 'Bearer test:pres-a', 'x-institution-id': MOSQUE_A },
      payload: { institutionName: 'Masjid Noor' },
    });
    assert.equal(pub1.statusCode, 201);
    assert.equal(pub1.json().report.revision, 1);

    // 5. Public endpoint (no auth!) returns totals only, never householdId or beneficiaryName
    const publicRes = await app.inject({
      method: 'GET',
      url: `/api/v1/public/reports/${MOSQUE_A}/2026-12`,
    });
    assert.equal(publicRes.statusCode, 200);
    const body = publicRes.json();
    assert.equal(body.revisionsCount, 1);
    assert.deepEqual(Object.keys(body.report).sort(), [
      'funds',
      'institutionId',
      'institutionName',
      'publishedAt',
      'revision',
      'yearMonth',
    ]);
    const general = body.report.funds.find((f: { fundCode: string }) => f.fundCode === 'general');
    assert.equal(general.totalInPaise, 100_000);
    assert.equal(general.closingPaise, 100_000);
    assert.equal(JSON.stringify(body).includes(HOUSEHOLD_1), false);

    // 6. Late entry in 2026-12 -> publishing again creates revision 2 while keeping revision 1
    await app.inject({
      method: 'POST',
      url: '/api/v1/ledger/entries',
      headers: {
        authorization: 'Bearer test:treas-a',
        'x-institution-id': MOSQUE_A,
        'idempotency-key': 'idem-rep-chanda-2',
      },
      payload: {
        fundCode: 'general',
        entryKind: 'chanda',
        amountPaise: 50_000,
        businessDate: '2026-12-10',
      },
    });

    const pub2 = await app.inject({
      method: 'POST',
      url: '/api/v1/reports/2026-12/publish',
      headers: { authorization: 'Bearer test:pres-a', 'x-institution-id': MOSQUE_A },
      payload: { institutionName: 'Masjid Noor' },
    });
    assert.equal(pub2.statusCode, 201);
    assert.equal(pub2.json().report.revision, 2);

    const publicRes2 = await app.inject({
      method: 'GET',
      url: `/api/v1/public/reports/${MOSQUE_A}/2026-12`,
    });
    assert.equal(publicRes2.json().revisionsCount, 2);
    const general2 = publicRes2.json().report.funds.find((f: { fundCode: string }) => f.fundCode === 'general');
    assert.equal(general2.closingPaise, 150_000);
  } finally {
    await app.close();
  }
});
