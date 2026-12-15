import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.ts';
import { InMemoryLedgerStore } from '../src/repositories/ledgerRepository.ts';
import { InMemoryPhase2Store } from '../src/repositories/phase2Repository.ts';

const MOSQUE_A = '11111111-1111-4111-8111-111111111111';

test('E-CASH / E-VCH / E-FIN / E-PRIV: cash count witnesses, voucher threshold & redaction, restricted transfer block', async () => {
  const ledgerStore = new InMemoryLedgerStore();
  const phase2Store = new InMemoryPhase2Store();

  const app = await buildApp({
    nodeEnv: 'test',
    allowTestTokens: true,
    ledgerStore,
    phase2Store,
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
      if (uid === 'comm-approver') {
        return {
          institutionId: MOSQUE_A,
          appUserId: 'u-comm',
          role: 'committee',
          canApproveVouchers: true,
          active: true,
        };
      }
      return null;
    },
  });

  try {
    // 1. Cash count requires 3 distinct people and derives total from denominations
    const badWitness = await app.inject({
      method: 'POST',
      url: '/api/v1/cash-counts',
      headers: {
        authorization: 'Bearer test:treas-a',
        'x-institution-id': MOSQUE_A,
        'idempotency-key': 'idem-cc-bad',
      },
      payload: {
        fundCode: 'general',
        sourceKind: 'jummah',
        recorderName: 'Ali',
        witness1Name: 'Ali',
        witness2Name: 'Bilal',
        denominations: [{ denominationPaise: 50000, count: 10 }],
        businessDate: '2026-12-11',
      },
    });
    assert.equal(badWitness.statusCode, 400);
    assert.equal(badWitness.json().code, 'WITNESSES_NOT_DISTINCT');

    const ccRes = await app.inject({
      method: 'POST',
      url: '/api/v1/cash-counts',
      headers: {
        authorization: 'Bearer test:treas-a',
        'x-institution-id': MOSQUE_A,
        'idempotency-key': 'idem-cc-1',
      },
      payload: {
        fundCode: 'general',
        sourceKind: 'jummah',
        recorderName: 'Ali',
        witness1Name: 'Imran',
        witness2Name: 'Bilal',
        denominations: [
          { denominationPaise: 50000, count: 12 },
          { denominationPaise: 10000, count: 10 },
        ],
        businessDate: '2026-12-11',
      },
    });
    assert.equal(ccRes.statusCode, 201);
    assert.equal(ccRes.json().cashCount.totalPaise, 700_000); // ₹7,000

    // 2. Welfare voucher above ₹5,000 threshold requires 2 approvals; committee sees redacted view
    const vRes = await app.inject({
      method: 'POST',
      url: '/api/v1/vouchers',
      headers: {
        authorization: 'Bearer test:treas-a',
        'x-institution-id': MOSQUE_A,
        'idempotency-key': 'idem-v-1',
      },
      payload: {
        fundCode: 'general',
        amountPaise: 600_000,
        purpose: 'medical',
        isWelfare: true,
        beneficiaryName: 'Beneficiary X',
        billPhotoRef: 's3://private/bill-1.jpg',
        paid: false,
        businessDate: '2026-12-11',
      },
    });
    assert.equal(vRes.statusCode, 201);
    const voucher = vRes.json().voucher;
    assert.equal(voucher.requiredApprovals, 2);

    const commView = await app.inject({
      method: 'GET',
      url: '/api/v1/vouchers',
      headers: { authorization: 'Bearer test:comm-approver', 'x-institution-id': MOSQUE_A },
    });
    assert.equal(commView.statusCode, 200);
    assert.equal(commView.json().vouchers[0].beneficiaryName, null);
    assert.equal(commView.json().vouchers[0].billPhotoRef, null);

    // Treasurer cannot approve (403)
    const treasApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/vouchers/${voucher.id}/decide`,
      headers: { authorization: 'Bearer test:treas-a', 'x-institution-id': MOSQUE_A },
      payload: { decision: 'approved' },
    });
    assert.equal(treasApprove.statusCode, 403);

    // President approves (1/2) -> still awaiting_approval; repeat by president fails (409)
    const presApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/vouchers/${voucher.id}/decide`,
      headers: { authorization: 'Bearer test:pres-a', 'x-institution-id': MOSQUE_A },
      payload: { decision: 'approved' },
    });
    assert.equal(presApprove.statusCode, 200);
    assert.equal(presApprove.json().voucher.status, 'awaiting_approval');

    const repeatApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/vouchers/${voucher.id}/decide`,
      headers: { authorization: 'Bearer test:pres-a', 'x-institution-id': MOSQUE_A },
      payload: { decision: 'approved' },
    });
    assert.equal(repeatApprove.statusCode, 409);

    // Committee approver gives 2nd approval -> approved!
    const commApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/vouchers/${voucher.id}/decide`,
      headers: { authorization: 'Bearer test:comm-approver', 'x-institution-id': MOSQUE_A },
      payload: { decision: 'approved' },
    });
    assert.equal(commApprove.statusCode, 200);
    assert.equal(commApprove.json().voucher.status, 'approved');

    // 3. Restricted fund (zakat) cannot transfer out (403)
    const badTransfer = await app.inject({
      method: 'POST',
      url: '/api/v1/transfers',
      headers: { authorization: 'Bearer test:treas-a', 'x-institution-id': MOSQUE_A },
      payload: {
        fromFundCode: 'zakat',
        toFundCode: 'general',
        amountPaise: 10000,
        reason: 'Forbidden transfer',
        businessDate: '2026-12-11',
      },
    });
    assert.equal(badTransfer.statusCode, 403);
    assert.equal(badTransfer.json().code, 'RESTRICTED_FUND_TRANSFER');

    // 3b. Money cannot move into a restricted fund either (F-6: only between General and Property income)
    const intoRestricted = await app.inject({
      method: 'POST',
      url: '/api/v1/transfers',
      headers: { authorization: 'Bearer test:treas-a', 'x-institution-id': MOSQUE_A },
      payload: {
        fromFundCode: 'general',
        toFundCode: 'zakat',
        amountPaise: 10000,
        reason: 'Zakat top-up',
        businessDate: '2026-12-11',
      },
    });
    assert.equal(intoRestricted.statusCode, 403);
    assert.equal(intoRestricted.json().code, 'RESTRICTED_FUND_TRANSFER');

    // 4. Unrestricted transfer (general -> property_income) needs 2 approvals
    const okTransfer = await app.inject({
      method: 'POST',
      url: '/api/v1/transfers',
      headers: { authorization: 'Bearer test:treas-a', 'x-institution-id': MOSQUE_A },
      payload: {
        fromFundCode: 'general',
        toFundCode: 'property_income',
        amountPaise: 50000,
        reason: 'Maintenance allocation',
        businessDate: '2026-12-11',
      },
    });
    assert.equal(okTransfer.statusCode, 201);
    const transferId = okTransfer.json().transfer.id;

    const tApp1 = await app.inject({
      method: 'POST',
      url: `/api/v1/transfers/${transferId}/decide`,
      headers: { authorization: 'Bearer test:pres-a', 'x-institution-id': MOSQUE_A },
      payload: { decision: 'approved' },
    });
    assert.equal(tApp1.json().transfer.status, 'awaiting_approval');

    const tApp2 = await app.inject({
      method: 'POST',
      url: `/api/v1/transfers/${transferId}/decide`,
      headers: { authorization: 'Bearer test:comm-approver', 'x-institution-id': MOSQUE_A },
      payload: { decision: 'approved' },
    });
    assert.equal(tApp2.json().transfer.status, 'approved');
  } finally {
    await app.close();
  }
});
