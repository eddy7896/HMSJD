import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.ts';
import { toPaise } from '../src/domain/money.ts';
import { InMemoryLedgerStore } from '../src/repositories/ledgerRepository.ts';

const MOSQUE = '11111111-1111-4111-8111-111111111111';

async function setup() {
  const ledgerStore = new InMemoryLedgerStore();
  const app = await buildApp({
    nodeEnv: 'test',
    allowTestTokens: true,
    ledgerStore,
    lookupMembership: async (uid, institutionId) => {
      const roles: Record<string, ['treasurer' | 'president' | 'committee', boolean]> = {
        treas: ['treasurer', false],
        pres: ['president', true],
        comm: ['committee', true],
      };
      const r = roles[uid];
      return r && institutionId === MOSQUE
        ? { institutionId, appUserId: `u-${uid}`, role: r[0], canApproveVouchers: r[1], active: true }
        : null;
    },
  });
  const call = (uid: string, method: 'GET' | 'POST', url: string, payload?: unknown) =>
    app.inject({
      method,
      url,
      headers: { authorization: `Bearer test:${uid}`, 'x-institution-id': MOSQUE },
      payload: payload as object | undefined,
    });
  const fund = async (code: 'general' | 'property_income') => {
    const f = await ledgerStore.findFundByCode(MOSQUE, code);
    assert.ok(f);
    return f;
  };
  return { app, ledgerStore, call, fund };
}

const body = (amountPaise: number) => ({
  fromFundCode: 'general',
  toFundCode: 'property_income',
  amountPaise,
  reason: 'Roof repair from rent',
  businessDate: '2026-12-11',
});

test('F-7 / E-FIN: two different approvers move the money once; one person cannot approve twice', async () => {
  const { app, ledgerStore, call, fund } = await setup();
  try {
    const general = await fund('general');
    const property = await fund('property_income');
    await ledgerStore.setOpeningBalance(MOSQUE, general.id, toPaise(500_000), new Date().toISOString());
    const made = await call('treas', 'POST', '/api/v1/transfers', body(200_000));
    assert.equal(made.statusCode, 201, made.body);
    const id = made.json().transfer.id;

    assert.equal(
      (await call('treas', 'POST', `/api/v1/transfers/${id}/decide`, { decision: 'approved' })).statusCode,
      403,
    );
    assert.equal(
      (await call('pres', 'POST', `/api/v1/transfers/${id}/decide`, { decision: 'approved' })).statusCode,
      200,
    );
    const twice = await call('pres', 'POST', `/api/v1/transfers/${id}/decide`, { decision: 'approved' });
    assert.equal(twice.statusCode, 409);
    assert.equal(twice.json().code, 'ALREADY_APPROVED');
    assert.equal(await ledgerStore.getFundBalance(MOSQUE, general.id), 500_000, 'nothing moves after one approval');

    const second = await call('comm', 'POST', `/api/v1/transfers/${id}/decide`, { decision: 'approved' });
    assert.equal(second.json().transfer.status, 'approved');
    assert.equal(await ledgerStore.getFundBalance(MOSQUE, general.id), 300_000);
    assert.equal(await ledgerStore.getFundBalance(MOSQUE, property.id), 200_000);
    const late = await call('comm', 'POST', `/api/v1/transfers/${id}/decide`, { decision: 'approved' });
    assert.equal(late.statusCode, 409, 'a decided transfer cannot move money again');
    assert.equal(ledgerStore.entries.filter((e) => e.entryKind === 'transfer_out').length, 1);
  } finally {
    await app.close();
  }
});

test('F-8 / E-FIN: a transfer that would overdraw the source is refused and moves nothing', async () => {
  const { app, ledgerStore, call, fund } = await setup();
  try {
    const general = await fund('general');
    await ledgerStore.setOpeningBalance(MOSQUE, general.id, toPaise(10_000), new Date().toISOString());
    const id = (await call('treas', 'POST', '/api/v1/transfers', body(50_000))).json().transfer.id;
    await call('pres', 'POST', `/api/v1/transfers/${id}/decide`, { decision: 'approved' });
    const refused = await call('comm', 'POST', `/api/v1/transfers/${id}/decide`, { decision: 'approved' });
    assert.equal(refused.statusCode, 409);
    assert.equal(refused.json().code, 'NEGATIVE_BALANCE');
    assert.equal(await ledgerStore.getFundBalance(MOSQUE, general.id), 10_000);
    assert.equal(ledgerStore.entries.length, 0);
  } finally {
    await app.close();
  }
});

test('F-7 / R-1: an approved transfer shows in the monthly report as money out of one fund and into the other', async () => {
  const { app, ledgerStore, call, fund } = await setup();
  try {
    const general = await fund('general');
    await ledgerStore.setOpeningBalance(MOSQUE, general.id, toPaise(500_000), new Date().toISOString());
    const id = (await call('treas', 'POST', '/api/v1/transfers', body(120_000))).json().transfer.id;
    await call('pres', 'POST', `/api/v1/transfers/${id}/decide`, { decision: 'approved' });
    await call('comm', 'POST', `/api/v1/transfers/${id}/decide`, { decision: 'approved' });
    const preview = await call('treas', 'GET', '/api/v1/reports/2026-12/preview');
    const row = (code: string) => preview.json().funds.find((f: { fundCode: string }) => f.fundCode === code);
    assert.equal(row('general').totalOutPaise, 120_000);
    assert.equal(row('property_income').totalInPaise, 120_000);
    assert.equal(row('general').closingPaise, 380_000);
  } finally {
    await app.close();
  }
});
