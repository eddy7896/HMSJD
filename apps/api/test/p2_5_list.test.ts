import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.ts';
import { InMemoryLedgerStore } from '../src/repositories/ledgerRepository.ts';
import { InMemoryPhase2Store } from '../src/repositories/phase2Repository.ts';

const MOSQUE_A = '11111111-1111-4111-8111-111111111111';
const MOSQUE_B = '22222222-2222-4222-8222-222222222222';

test('E-TEN / E-PRIV / E-RBAC: GET /transfers lists only this mosque, hides the creator, and needs the ledger right', async () => {
  const phase2Store = new InMemoryPhase2Store();
  await phase2Store.insertTransfer({
    institutionId: MOSQUE_A,
    fromFundCode: 'general',
    toFundCode: 'property_income',
    amountPaise: 50000,
    reason: 'Maintenance',
    status: 'awaiting_approval',
    createdByUserId: 'secret-user-id',
    businessDate: '2026-12-11',
  });
  await phase2Store.insertTransfer({
    institutionId: MOSQUE_B,
    fromFundCode: 'general',
    toFundCode: 'property_income',
    amountPaise: 99999,
    reason: 'Other mosque',
    status: 'awaiting_approval',
    createdByUserId: 'x',
    businessDate: '2026-12-11',
  });
  const app = await buildApp({
    nodeEnv: 'test',
    allowTestTokens: true,
    ledgerStore: new InMemoryLedgerStore(),
    phase2Store,
    lookupMembership: async (uid, institutionId) => {
      if (institutionId !== MOSQUE_A) return null;
      const role = uid === 'treas' ? 'treasurer' : uid === 'sa' ? 'platform_admin' : null;
      return role
        ? { institutionId: MOSQUE_A, appUserId: `u-${uid}`, role, canApproveVouchers: false, active: true }
        : null;
    },
  });
  try {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/transfers',
      headers: { authorization: 'Bearer test:treas', 'x-institution-id': MOSQUE_A },
    });
    assert.equal(res.statusCode, 200);
    const list = res.json().transfers;
    assert.equal(list.length, 1);
    assert.equal(list[0].reason, 'Maintenance');
    assert.equal(list[0].requiredApprovals, 2);
    assert.equal(list[0].approvedCount, 0);
    assert.equal('createdByUserId' in list[0], false);

    const other = await app.inject({
      method: 'GET',
      url: '/api/v1/transfers',
      headers: { authorization: 'Bearer test:treas', 'x-institution-id': MOSQUE_B },
    });
    assert.equal(other.statusCode, 403);

    const denied = await app.inject({
      method: 'GET',
      url: '/api/v1/transfers',
      headers: { authorization: 'Bearer test:sa', 'x-institution-id': MOSQUE_A },
    });
    assert.equal(denied.statusCode, 403);

    const anon = await app.inject({ method: 'GET', url: '/api/v1/transfers' });
    assert.equal(anon.statusCode, 401);
  } finally {
    await app.close();
  }
});
