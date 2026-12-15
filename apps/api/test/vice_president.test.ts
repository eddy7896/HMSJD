import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.ts';
import { toPaise } from '../src/domain/money.ts';
import { InMemoryMemberStore } from '../src/repositories/memberRepository.ts';
import { InMemoryLedgerStore } from '../src/repositories/ledgerRepository.ts';
import { InMemoryPhase2Store } from '../src/repositories/phase2Repository.ts';
import { InMemorySettingsStore } from '../src/repositories/settingsRepository.ts';

const MOSQUE = '11111111-1111-4111-8111-111111111111';

type TestRole = 'treasurer' | 'president' | 'vice_president' | 'committee';
const PEOPLE: Record<string, { role: TestRole; approve: boolean }> = {
  treas: { role: 'treasurer', approve: false },
  pres: { role: 'president', approve: true },
  vp: { role: 'vice_president', approve: false },
};

async function setup() {
  const ledgerStore = new InMemoryLedgerStore();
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
    phase2Store: new InMemoryPhase2Store(),
    memberStore,
    settingsStore: new InMemorySettingsStore(),
    lookupMembership: async (uid, institutionId) => {
      const p = PEOPLE[uid];
      if (!p || institutionId !== MOSQUE) return null;
      return {
        institutionId,
        appUserId: `u-${uid}`,
        role: p.role as never,
        canApproveVouchers: p.approve,
        active: true,
      };
    },
  });
  let n = 0;
  const call = (uid: string, method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) =>
    app.inject({
      method,
      url,
      headers: {
        authorization: `Bearer test:${uid}`,
        'x-institution-id': MOSQUE,
        'idempotency-key': `vp-${++n}`,
      },
      payload: payload as object | undefined,
    });
  const general = await ledgerStore.findFundByCode(MOSQUE, 'general');
  assert.ok(general);
  await ledgerStore.setOpeningBalance(MOSQUE, general.id, toPaise(5_000_000), new Date().toISOString());
  const voucher = async (amountPaise: number) => {
    const res = await call('treas', 'POST', '/api/v1/vouchers', {
      fundCode: 'general',
      amountPaise,
      purpose: 'repairs',
      billPhotoRef: 'photo-ref-1',
      paid: false,
      businessDate: '2026-12-11',
      beneficiaryName: 'Payee One',
    });
    assert.equal(res.statusCode, 201, res.body);
    return res.json().voucher as { id: string };
  };
  return { app, ledgerStore, call, voucher };
}

test('vice president: approves a voucher', async () => {
  const { app, call, voucher } = await setup();
  try {
    const v = await voucher(100_000);
    const res = await call('vp', 'POST', `/api/v1/vouchers/${v.id}/decide`, { decision: 'approved' });
    assert.equal(res.statusCode, 200, res.body);
    assert.equal(res.json().voucher.status, 'approved');
  } finally {
    await app.close();
  }
});

test('vice president: a two-approval voucher completes with the president and a vice president', async () => {
  const { app, call, voucher } = await setup();
  try {
    const v = await voucher(800_000);
    const first = await call('pres', 'POST', `/api/v1/vouchers/${v.id}/decide`, { decision: 'approved' });
    assert.equal(first.json().voucher.status, 'awaiting_approval');
    const second = await call('vp', 'POST', `/api/v1/vouchers/${v.id}/decide`, { decision: 'approved' });
    assert.equal(second.statusCode, 200, second.body);
    assert.equal(second.json().voucher.status, 'approved');
  } finally {
    await app.close();
  }
});

test('vice president: approves a transfer and a correction, and publishes a report', async () => {
  const { app, call } = await setup();
  try {
    const made = await call('treas', 'POST', '/api/v1/transfers', {
      fromFundCode: 'general',
      toFundCode: 'property_income',
      amountPaise: 200_000,
      reason: 'Roof repair from rent',
      businessDate: '2026-12-11',
    });
    assert.equal(made.statusCode, 201, made.body);
    const id = made.json().transfer.id;
    assert.equal(
      (await call('pres', 'POST', `/api/v1/transfers/${id}/decide`, { decision: 'approved' })).statusCode,
      200,
    );
    const done = await call('vp', 'POST', `/api/v1/transfers/${id}/decide`, { decision: 'approved' });
    assert.equal(done.statusCode, 200, done.body);

    const proposed = await call('treas', 'POST', '/api/v1/funds/zakat/opening-balance', { openingBalancePaise: 1000 });
    assert.equal(proposed.statusCode, 202);
    const decided = await call('vp', 'POST', `/api/v1/ledger/corrections/${proposed.json().request.id}/decision`, {
      decision: 'approved',
    });
    assert.equal(decided.statusCode, 200, decided.body);

    const pub = await call('vp', 'POST', '/api/v1/reports/2026-11/publish', { institutionName: 'Masjid Noor' });
    assert.equal(pub.statusCode, 201, pub.body);
  } finally {
    await app.close();
  }
});

test('vice president: cannot manage members, change settings or record money', async () => {
  const { app, call } = await setup();
  try {
    const denied: Array<[string, 'POST' | 'PUT', string, unknown]> = [
      ['invite', 'POST', '/api/v1/members/invites', { phoneE164: '+910000000001', role: 'committee' }],
      ['revoke', 'POST', '/api/v1/members/u-treas/revoke', {}],
      ['settings', 'PUT', '/api/v1/settings', { voucherThresholdPaise: 300_000 }],
      ['ledger entry', 'POST', '/api/v1/ledger/entries', { fundCode: 'general', amountPaise: 100, direction: 'in' }],
      ['voucher', 'POST', '/api/v1/vouchers', { fundCode: 'general', amountPaise: 100, purpose: 'x' }],
    ];
    for (const [name, method, url, body] of denied) {
      const res = await call('vp', method, url, body);
      assert.equal(res.statusCode, 403, `${name}: ${res.body}`);
    }
  } finally {
    await app.close();
  }
});
