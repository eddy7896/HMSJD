import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canApproveCorrections,
  canProposeOpening,
  canProposeReversal,
  decideCorrection,
  entryKindLabel,
  type FundView,
  listCorrections,
  listFunds,
  listLedger,
  type LedgerRow,
  parseOpeningRupees,
  proposeOpeningBalance,
  reverseEntry,
  reversalNeedsPresident,
} from '../src/offline/funds.ts';
import type { Session } from '../src/offline/session.ts';

const session: Session = { uid: 'u1', token: 'tok', institutionId: 'inst-1', role: 'treasurer' };

function fakeFetch(status: number, body: unknown) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const row = (over: Partial<LedgerRow>): LedgerRow => ({
  id: 'e1',
  fundId: 'f1',
  entryKind: 'chanda',
  amountPaise: 100,
  beneficiaryName: null,
  reason: null,
  reversesEntryId: null,
  businessDate: '2026-12-10',
  receiptNumber: null,
  ...over,
});

test('F-4: cash counts, vouchers and transfers wait for the president; chanda does not', () => {
  for (const k of ['cash_count', 'voucher', 'transfer_in', 'transfer_out'])
    assert.equal(reversalNeedsPresident(k), true);
  assert.equal(reversalNeedsPresident('chanda'), false);
});

test('F-3 / F-4: a reverse button shows for the treasurer only, once per entry, never on a reversal', () => {
  const e = row({ id: 'e1' });
  const rev = row({ id: 'r1', entryKind: 'reversal', reversesEntryId: 'e1' });
  assert.equal(canProposeReversal(e, [e], 'treasurer'), true);
  assert.equal(canProposeReversal(e, [e, rev], 'treasurer'), false, 'already reversed');
  assert.equal(canProposeReversal(rev, [e, rev], 'treasurer'), false);
  assert.equal(canProposeReversal(e, [e], 'president'), false);
  assert.equal(canProposeReversal(e, [e], 'committee'), false);
});

test("F-10: an opening balance can be proposed once, and approval buttons are the president's alone", () => {
  const fund: FundView = {
    id: 'f1',
    code: 'general',
    restricted: false,
    openingBalancePaise: null,
    openingBalanceSetAt: null,
    balancePaise: 0,
  };
  assert.equal(canProposeOpening(fund, [], 'treasurer'), true);
  assert.equal(canProposeOpening({ ...fund, openingBalanceSetAt: '2026-12-01T00:00:00Z' }, [], 'treasurer'), false);
  const waiting = [{ id: 'c1', kind: 'opening_balance', status: 'pending', fundId: 'f1' }] as never;
  assert.equal(canProposeOpening(fund, waiting, 'treasurer'), false);
  assert.equal(canProposeOpening(fund, [], 'president'), false);
  assert.equal(canApproveCorrections('president'), true);
  assert.equal(canApproveCorrections('treasurer'), false);
  assert.equal(canApproveCorrections('committee'), false);
});

test('F-10: rupees to paise allows zero but not nonsense', () => {
  assert.equal(parseOpeningRupees('0'), 0);
  assert.equal(parseOpeningRupees('0.00'), 0);
  assert.equal(parseOpeningRupees('2500.50'), 250050);
  assert.equal(parseOpeningRupees('-5'), null);
  assert.equal(parseOpeningRupees('abc'), null);
});

test('funds, ledger and corrections lists call the right routes', async () => {
  const f = fakeFetch(200, { funds: [{ code: 'general' }], entries: [], corrections: [] });
  assert.ok((await listFunds('https://api.test', session, f.impl)).ok);
  await listLedger('https://api.test', session, 'zakat', f.impl);
  await listCorrections('https://api.test', session, 'pending', f.impl);
  assert.deepEqual(
    f.calls.map((c) => c.url),
    [
      'https://api.test/api/v1/funds',
      'https://api.test/api/v1/ledger?fundCode=zakat',
      'https://api.test/api/v1/ledger/corrections?status=pending',
    ],
  );
});

test('F-10: proposing an opening balance sends paise and reads the waiting request', async () => {
  const f = fakeFetch(202, { request: { id: 'c1', status: 'pending' } });
  const r = await proposeOpeningBalance('https://api.test', session, 'general', '1200.50', f.impl);
  assert.ok(r.ok && r.correction.id === 'c1');
  assert.equal(f.calls[0].init.body, JSON.stringify({ openingBalancePaise: 120050 }));
  const bad = await proposeOpeningBalance('https://api.test', session, 'general', 'x', f.impl);
  assert.deepEqual(bad, { ok: false, reason: 'INVALID_MONEY' });
  assert.equal(f.calls.length, 1, 'bad input is never sent');
});

test('F-4: a reversal says done for chanda and waiting for the rest, with a fresh key each time', async () => {
  const done = fakeFetch(201, { entry: { id: 'x' } });
  const r1 = await reverseEntry(
    'https://api.test',
    session,
    'e 1',
    ' Wrong amount ',
    '2026-12-12',
    done.impl,
    () => 'k1',
  );
  assert.ok(r1.ok && r1.outcome === 'done');
  assert.equal(done.calls[0].url, 'https://api.test/api/v1/ledger/entries/e%201/reverse');
  assert.equal((done.calls[0].init.headers as Record<string, string>)['Idempotency-Key'], 'reverse-k1');
  assert.equal(done.calls[0].init.body, JSON.stringify({ reason: 'Wrong amount', businessDate: '2026-12-12' }));

  const wait = fakeFetch(202, { request: { id: 'c9' } });
  const r2 = await reverseEntry('https://api.test', session, 'e1', 'Counted twice', '2026-12-12', wait.impl);
  assert.ok(r2.ok && r2.outcome === 'waiting' && r2.correction?.id === 'c9');

  const none = await reverseEntry('https://api.test', session, 'e1', '  ', '2026-12-12', wait.impl);
  assert.deepEqual(none, { ok: false, reason: 'VALIDATION_FAILED' });
});

test('F-4 / F-10: the president decision goes to the decision route, with the reason only when given', async () => {
  const f = fakeFetch(200, { correction: { id: 'c1', status: 'approved' } });
  await decideCorrection('https://api.test', session, 'c1', 'approved', undefined, f.impl);
  assert.equal(f.calls[0].url, 'https://api.test/api/v1/ledger/corrections/c1/decision');
  assert.equal(f.calls[0].init.body, JSON.stringify({ decision: 'approved' }));
  await decideCorrection('https://api.test', session, 'c1', 'rejected', ' Check the slip ', f.impl);
  assert.equal(f.calls[1].init.body, JSON.stringify({ decision: 'rejected', reason: 'Check the slip' }));
  const own = fakeFetch(403, { code: 'OWN_REQUEST' });
  assert.deepEqual(await decideCorrection('https://api.test', session, 'c1', 'approved', undefined, own.impl), {
    ok: false,
    reason: 'OWN_REQUEST',
  });
});

test('entryKindLabel gives readable names in both languages and passes unknown kinds through', () => {
  assert.equal(entryKindLabel('cash_count'), 'Cash count');
  assert.equal(entryKindLabel('voucher', 'ur'), 'واؤچر');
  assert.equal(entryKindLabel('something_new'), 'something_new');
});
