import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.ts';
import { InMemoryLedgerStore } from '../src/repositories/ledgerRepository.ts';

const MOSQUE_A = '11111111-1111-4111-8111-111111111111';
const MOSQUE_B = '22222222-2222-4222-8222-222222222222';

function members(uid: string, institutionId: string) {
  const table: Record<string, { id: string; role: 'treasurer' | 'president' | 'committee' }> = {
    treas: { id: 'u-treas', role: 'treasurer' },
    pres: { id: 'u-pres', role: 'president' },
    comm: { id: 'u-comm', role: 'committee' },
    'pres-b': { id: 'u-pres-b', role: 'president' },
  };
  const m = table[uid];
  if (!m) return null;
  const home = uid === 'pres-b' ? MOSQUE_B : MOSQUE_A;
  if (institutionId !== home) return null;
  return { institutionId: home, appUserId: m.id, role: m.role, canApproveVouchers: false, active: true };
}

async function setup() {
  const ledgerStore = new InMemoryLedgerStore();
  const app = await buildApp({
    nodeEnv: 'test',
    allowTestTokens: true,
    ledgerStore,
    lookupMembership: async (uid, institutionId) => members(uid, institutionId),
  });
  const call = (uid: string, method: 'GET' | 'POST', url: string, payload?: unknown, key?: string, mosque = MOSQUE_A) =>
    app.inject({
      method,
      url,
      headers: {
        authorization: `Bearer test:${uid}`,
        'x-institution-id': mosque,
        ...(key ? { 'idempotency-key': key } : {}),
      },
      payload: payload as object | undefined,
    });
  return { app, ledgerStore, call };
}

test('F-10: an opening balance counts only after the president approves it, and not by the proposer', async () => {
  const { app, ledgerStore, call } = await setup();
  try {
    const proposed = await call('treas', 'POST', '/api/v1/funds/general/opening-balance', {
      openingBalancePaise: 250000,
    });
    assert.equal(proposed.statusCode, 202);
    const id = proposed.json().request.id;

    const before = (await call('treas', 'GET', '/api/v1/funds'))
      .json()
      .funds.find((f: { code: string }) => f.code === 'general');
    assert.equal(before.balancePaise, 0, 'not applied while waiting');
    assert.equal(before.openingBalanceSetAt, null);

    const again = await call('treas', 'POST', '/api/v1/funds/general/opening-balance', { openingBalancePaise: 1 });
    assert.equal(again.statusCode, 409);
    assert.equal(again.json().code, 'CORRECTION_ALREADY_PENDING');

    // Only the president holds the right: treasurer and committee are refused.
    for (const uid of ['treas', 'comm']) {
      const denied = await call(uid, 'POST', `/api/v1/ledger/corrections/${id}/decision`, { decision: 'approved' });
      assert.equal(denied.statusCode, 403, uid);
    }

    const rejected = await call('pres', 'POST', `/api/v1/ledger/corrections/${id}/decision`, {
      decision: 'rejected',
      reason: 'Check the bank book',
    });
    assert.equal(rejected.statusCode, 200);
    assert.equal(rejected.json().correction.status, 'rejected');
    const stillZero = (await call('treas', 'GET', '/api/v1/funds'))
      .json()
      .funds.find((f: { code: string }) => f.code === 'general');
    assert.equal(stillZero.balancePaise, 0);

    // After a rejection the treasurer may propose again.
    const second = await call('treas', 'POST', '/api/v1/funds/general/opening-balance', {
      openingBalancePaise: 300000,
    });
    assert.equal(second.statusCode, 202);
    const approve = await call('pres', 'POST', `/api/v1/ledger/corrections/${second.json().request.id}/decision`, {
      decision: 'approved',
    });
    assert.equal(approve.statusCode, 200);
    const after = (await call('treas', 'GET', '/api/v1/funds'))
      .json()
      .funds.find((f: { code: string }) => f.code === 'general');
    assert.equal(after.balancePaise, 300000);
    assert.notEqual(after.openingBalanceSetAt, null);

    const decidedTwice = await call('pres', 'POST', `/api/v1/ledger/corrections/${second.json().request.id}/decision`, {
      decision: 'approved',
    });
    assert.equal(decidedTwice.statusCode, 409);
    const tooLate = await call('treas', 'POST', '/api/v1/funds/general/opening-balance', { openingBalancePaise: 5 });
    assert.equal(tooLate.statusCode, 409);
    assert.equal(tooLate.json().code, 'OPENING_BALANCE_ALREADY_SET');

    const actions = ledgerStore.audits.map((a) => a.action);
    assert.ok(actions.includes('fund.opening_balance_proposed'));
    assert.ok(actions.includes('fund.opening_balance_set'));
    assert.ok(actions.includes('correction.approved'));
    assert.ok(actions.includes('correction.rejected'));
  } finally {
    await app.close();
  }
});

test('F-4: reversing a cash count waits for the president; a chanda reversal does not', async () => {
  const { app, ledgerStore, call } = await setup();
  try {
    await ledgerStore.ensureFunds(MOSQUE_A);
    const cash = await call(
      'treas',
      'POST',
      '/api/v1/ledger/entries',
      { fundCode: 'general', entryKind: 'cash_count', amountPaise: 80000, businessDate: '2026-12-10' },
      'k-cash',
    );
    const chanda = await call(
      'treas',
      'POST',
      '/api/v1/ledger/entries',
      { fundCode: 'general', entryKind: 'chanda', amountPaise: 20000, businessDate: '2026-12-10' },
      'k-chanda',
    );
    const cashId = cash.json().entry.id;
    const chandaId = chanda.json().entry.id;

    // Chanda: immediate.
    const direct = await call(
      'treas',
      'POST',
      `/api/v1/ledger/entries/${chandaId}/reverse`,
      { reason: 'Wrong amount', businessDate: '2026-12-10' },
      'k-rev-chanda',
    );
    assert.equal(direct.statusCode, 201);
    assert.equal(direct.json().entry.amountPaise, -20000);

    // Cash count: only a request. The balance does not move.
    const asked = await call(
      'treas',
      'POST',
      `/api/v1/ledger/entries/${cashId}/reverse`,
      { reason: 'Counted twice', businessDate: '2026-12-11' },
      'k-rev-cash',
    );
    assert.equal(asked.statusCode, 202);
    assert.equal(asked.json().entry, undefined);
    const reqId = asked.json().request.id;
    assert.equal(await ledgerStore.getFundBalance(MOSQUE_A, cash.json().entry.fundId), 80000);

    // The same retry returns the same request; a new key for the same entry is refused.
    const retry = await call(
      'treas',
      'POST',
      `/api/v1/ledger/entries/${cashId}/reverse`,
      { reason: 'Counted twice', businessDate: '2026-12-11' },
      'k-rev-cash',
    );
    assert.equal(retry.statusCode, 202);
    assert.equal(retry.json().request.id, reqId);
    const dup = await call(
      'treas',
      'POST',
      `/api/v1/ledger/entries/${cashId}/reverse`,
      { reason: 'Counted twice', businessDate: '2026-12-11' },
      'k-rev-cash-2',
    );
    assert.equal(dup.statusCode, 409);
    assert.equal(dup.json().code, 'CORRECTION_ALREADY_PENDING');

    // The treasurer cannot approve it; the president can; it posts exactly once.
    const own = await call('treas', 'POST', `/api/v1/ledger/corrections/${reqId}/decision`, { decision: 'approved' });
    assert.equal(own.statusCode, 403);
    const list = await call('comm', 'GET', '/api/v1/ledger/corrections?status=pending');
    assert.equal(list.statusCode, 200);
    assert.equal(list.json().corrections.length, 1);

    const approved = await call('pres', 'POST', `/api/v1/ledger/corrections/${reqId}/decision`, {
      decision: 'approved',
    });
    assert.equal(approved.statusCode, 200);
    const result = approved.json().correction;
    assert.equal(result.status, 'approved');
    assert.ok(result.resultEntryId);
    assert.equal(await ledgerStore.getFundBalance(MOSQUE_A, cash.json().entry.fundId), 0);
    const again = await call('pres', 'POST', `/api/v1/ledger/corrections/${reqId}/decision`, { decision: 'approved' });
    assert.equal(again.statusCode, 409);
    const reversals = ledgerStore.entries.filter((e) => e.entryKind === 'reversal' && e.reversesEntryId === cashId);
    assert.equal(reversals.length, 1, 'reversed once');
    assert.ok(ledgerStore.audits.some((a) => a.action === 'ledger.reversal_proposed'));
    assert.ok(ledgerStore.audits.some((a) => a.action === 'correction.approved'));
  } finally {
    await app.close();
  }
});

test('F-4: a rejected reversal leaves the ledger alone and can be asked again', async () => {
  const { app, ledgerStore, call } = await setup();
  try {
    await ledgerStore.ensureFunds(MOSQUE_A);
    const v = await call(
      'treas',
      'POST',
      '/api/v1/ledger/entries',
      { fundCode: 'general', entryKind: 'cash_count', amountPaise: 5000, businessDate: '2026-12-10' },
      'k-1',
    );
    const id = v.json().entry.id;
    const asked = await call(
      'treas',
      'POST',
      `/api/v1/ledger/entries/${id}/reverse`,
      { reason: 'Mistake', businessDate: '2026-12-10' },
      'k-2',
    );
    const no = await call('pres', 'POST', `/api/v1/ledger/corrections/${asked.json().request.id}/decision`, {
      decision: 'rejected',
      reason: 'Count was right',
    });
    assert.equal(no.statusCode, 200);
    assert.equal(await ledgerStore.getFundBalance(MOSQUE_A, v.json().entry.fundId), 5000);
    const bad = await call('pres', 'POST', `/api/v1/ledger/corrections/${asked.json().request.id}/decision`, {
      decision: 'maybe',
    });
    assert.equal(bad.statusCode, 400);
    const again = await call(
      'treas',
      'POST',
      `/api/v1/ledger/entries/${id}/reverse`,
      { reason: 'Mistake, with the slip', businessDate: '2026-12-10' },
      'k-3',
    );
    assert.equal(again.statusCode, 202);
  } finally {
    await app.close();
  }
});

test("E-TEN: a president of another mosque cannot see or decide this mosque's corrections", async () => {
  const { app, ledgerStore, call } = await setup();
  try {
    await ledgerStore.ensureFunds(MOSQUE_A);
    const proposed = await call('treas', 'POST', '/api/v1/funds/zakat/opening-balance', { openingBalancePaise: 100 });
    const id = proposed.json().request.id;
    const list = await call('pres-b', 'GET', '/api/v1/ledger/corrections', undefined, undefined, MOSQUE_A);
    assert.equal(list.statusCode, 403, 'not a member of mosque A');
    const own = await call('pres-b', 'GET', '/api/v1/ledger/corrections', undefined, undefined, MOSQUE_B);
    assert.equal(own.json().corrections.length, 0);
    const decide = await call(
      'pres-b',
      'POST',
      `/api/v1/ledger/corrections/${id}/decision`,
      { decision: 'approved' },
      undefined,
      MOSQUE_B,
    );
    assert.equal(decide.statusCode, 404);
    assert.equal((await ledgerStore.findCorrectionRequest(MOSQUE_A, id))?.status, 'pending');
  } finally {
    await app.close();
  }
});

test('F-4 / F-10: the service refuses to let the proposer decide, even if a role ever allowed it', async () => {
  const { decideCorrection, proposeOpeningBalance } = await import('../src/services/ledgerService.ts');
  const store = new InMemoryLedgerStore();
  const proposal = await proposeOpeningBalance(store, {
    institutionId: MOSQUE_A,
    actorUserId: 'u-same',
    fundCode: 'general',
    openingBalancePaise: 100,
  });
  await assert.rejects(
    decideCorrection(store, {
      institutionId: MOSQUE_A,
      actorUserId: 'u-same',
      requestId: proposal.id,
      decision: 'approved',
    }),
    { code: 'OWN_REQUEST' },
  );
});
