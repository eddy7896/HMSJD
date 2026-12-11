import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCashCountPayload, DENOMINATIONS_PAISE, totalPaise } from '../src/offline/cashCount.ts';
import { OfflineQueue } from '../src/offline/syncQueue.ts';

const base = {
  fundCode: 'general',
  sourceKind: 'jummah' as const,
  recorderName: 'Aslam',
  witness1Name: 'Bilal',
  witness2Name: 'Chand',
  businessDate: '2026-12-11',
  counts: { 50000: 2, 1000: 5 } as Record<number, number>,
};

test('E-CASH: total is derived from denominations as integer paise', () => {
  assert.equal(totalPaise({ 50000: 2, 1000: 5, 200: 0 }), 105000);
  assert.ok(Number.isInteger(totalPaise({ 50000: 3 })));
  assert.ok(DENOMINATIONS_PAISE.includes(50000));
});

test('E-CASH: payload lists only non-zero lines and carries no client-entered total', () => {
  const r = buildCashCountPayload(base);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.deepEqual(r.payload.denominations, [
    { denominationPaise: 50000, count: 2 },
    { denominationPaise: 1000, count: 5 },
  ]);
  assert.equal('totalPaise' in r.payload, false);
});

test('E-CASH: recorder and two witnesses must be three different people', () => {
  const same = buildCashCountPayload({ ...base, witness2Name: ' bilal ' });
  assert.deepEqual(same, { ok: false, code: 'WITNESSES_NOT_DISTINCT' });
  const missing = buildCashCountPayload({ ...base, witness1Name: '  ' });
  assert.deepEqual(missing, { ok: false, code: 'WITNESSES_REQUIRED' });
});

test('E-CASH: empty or non-integer counts are rejected', () => {
  assert.deepEqual(buildCashCountPayload({ ...base, counts: {} }), { ok: false, code: 'NO_CASH' });
  assert.deepEqual(buildCashCountPayload({ ...base, counts: { 1000: 1.5 } }), { ok: false, code: 'INVALID_COUNT' });
  assert.deepEqual(buildCashCountPayload({ ...base, counts: { 1000: -1 } }), { ok: false, code: 'INVALID_COUNT' });
});

test('E-SYNC: a cash count queues once as cash_count and stays account-scoped', () => {
  const q = new OfflineQueue();
  const r = buildCashCountPayload(base);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  q.enqueue({ accountUid: 'a', institutionId: 'i', kind: 'cash_count', payload: r.payload });
  assert.equal(q.listForAccount('a', 'i').length, 1);
  assert.equal(q.listForAccount('b', 'i').length, 0);
  assert.equal(q.listForAccount('a', 'i')[0].kind, 'cash_count');
});
