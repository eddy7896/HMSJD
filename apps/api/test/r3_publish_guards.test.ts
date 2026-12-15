import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.ts';
import { toPaise } from '../src/domain/money.ts';
import { InMemoryMemberStore } from '../src/repositories/memberRepository.ts';
import { InMemoryLedgerStore } from '../src/repositories/ledgerRepository.ts';
import { InMemoryPhase2Store } from '../src/repositories/phase2Repository.ts';

const MOSQUE = '11111111-1111-4111-8111-111111111111';

test('R-3: the server blocks publishing while a voucher of that month awaits approval, whatever the client says', async () => {
  const ledgerStore = new InMemoryLedgerStore();
  const phase2Store = new InMemoryPhase2Store();
  const memberStore = new InMemoryMemberStore();
  memberStore.institutions.set(MOSQUE, {
    id: MOSQUE,
    name: 'Masjid Noor',
    adminUnitId: null,
    status: 'verified',
    statusReason: null,
  });
  const app = await buildApp({
    nodeEnv: 'test',
    allowTestTokens: true,
    ledgerStore,
    phase2Store,
    memberStore,
    lookupMembership: async (uid, institutionId) =>
      institutionId === MOSQUE && uid === 'pres'
        ? { institutionId: MOSQUE, appUserId: 'u-pres', role: 'president', canApproveVouchers: true, active: true }
        : institutionId === MOSQUE && uid === 'treas'
          ? { institutionId: MOSQUE, appUserId: 'u-treas', role: 'treasurer', canApproveVouchers: false, active: true }
          : null,
  });
  const publish = (month: string) =>
    app.inject({
      method: 'POST',
      url: `/api/v1/reports/${month}/publish`,
      headers: { authorization: 'Bearer test:pres', 'x-institution-id': MOSQUE },
      payload: { institutionName: 'Masjid Noor', hasAwaitingVouchers: false },
    });
  try {
    await phase2Store.insertVoucher({
      institutionId: MOSQUE,
      fundCode: 'general',
      amountPaise: toPaise(1000),
      purpose: 'repairs',
      isWelfare: false,
      beneficiaryName: null,
      billPhotoRef: 'ref',
      paid: false,
      status: 'awaiting_approval',
      requiredApprovals: 1,
      createdByUserId: 'u-treas',
      ledgerEntryId: null,
      businessDate: '2026-12-05',
    });
    const blocked = await publish('2026-12');
    assert.equal(blocked.statusCode, 409);
    assert.equal(blocked.json().code, 'VOUCHERS_AWAITING_APPROVAL');
    assert.equal((await publish('2026-11')).statusCode, 201, 'another month is not affected');

    // A correction nobody decided yet also blocks publishing.
    const proposed = await app.inject({
      method: 'POST',
      url: '/api/v1/funds/zakat/opening-balance',
      headers: { authorization: 'Bearer test:treas', 'x-institution-id': MOSQUE },
      payload: { openingBalancePaise: 1000 },
    });
    assert.equal(proposed.statusCode, 202);
    const pending = await publish('2026-10');
    assert.equal(pending.statusCode, 409);
    assert.equal(pending.json().code, 'CORRECTIONS_PENDING');
  } finally {
    await app.close();
  }
});
