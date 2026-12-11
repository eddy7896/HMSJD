import assert from 'node:assert/strict';
import test from 'node:test';
import { createApiSender } from '../src/offline/apiSender.ts';
import { OfflineQueue, type QueueItem } from '../src/offline/syncQueue.ts';

const INST = '11111111-1111-4111-8111-111111111111';

function item(kind: QueueItem['kind'], payload: Record<string, unknown>): QueueItem {
  return {
    id: 'i1',
    clientEventId: 'evt-1',
    accountUid: 'u',
    institutionId: INST,
    kind,
    payload,
    status: 'waiting',
    createdAt: '2026-12-11T10:00:00Z',
  };
}

function fakeFetch(status: number, body: unknown = {}) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const base = (impl: typeof fetch) => ({ baseUrl: 'https://api.test', getToken: async () => 'tok', fetchImpl: impl });

test('E-SYNC: chanda goes to ledger entries with idempotency key = clientEventId and institution header', async () => {
  const f = fakeFetch(201);
  const r = await createApiSender(base(f.impl))(item('chanda_record', { fundCode: 'general', amountPaise: 500 }));
  assert.deepEqual(r, { ok: true });
  assert.equal(f.calls[0].url, 'https://api.test/api/v1/ledger/entries');
  const h = f.calls[0].init.headers as Record<string, string>;
  assert.equal(h['Idempotency-Key'], 'evt-1');
  assert.equal(h['x-institution-id'], INST);
  assert.equal(h.Authorization, 'Bearer tok');
  assert.equal(JSON.parse(String(f.calls[0].init.body)).clientEventId, 'evt-1');
});

test('E-SYNC: household and cash count use their own routes', async () => {
  const a = fakeFetch(201);
  await createApiSender(base(a.impl))(item('household_create', { headName: 'T' }));
  assert.equal(a.calls[0].url, 'https://api.test/api/v1/households');
  const b = fakeFetch(201);
  await createApiSender(base(b.impl))(item('cash_count', { sourceKind: 'jummah' }));
  assert.equal(b.calls[0].url, 'https://api.test/api/v1/cash-counts');
});

test('E-SYNC: network error, 5xx, 429 and 401 stay retryable; other 4xx need attention with the code', async () => {
  for (const status of [500, 503, 429, 401]) {
    const r = await createApiSender(base(fakeFetch(status).impl))(item('chanda_record', {}));
    assert.equal(r.ok === false && r.retryable, true, `status ${status}`);
  }
  const bad = await createApiSender(base(fakeFetch(400, { code: 'INVALID_MONEY', requestId: 'r' }).impl))(
    item('chanda_record', {}),
  );
  assert.deepEqual(bad, { ok: false, retryable: false, reason: 'INVALID_MONEY' });
  const net = await createApiSender({
    ...base(fakeFetch(200).impl),
    fetchImpl: (async () => {
      throw new TypeError('offline');
    }) as unknown as typeof fetch,
  })(item('chanda_record', {}));
  assert.equal(net.ok === false && net.retryable, true);
});

test('E-SYNC: a missing token keeps the item waiting and sends nothing', async () => {
  const f = fakeFetch(201);
  const r = await createApiSender({ ...base(f.impl), getToken: async () => null })(item('chanda_record', {}));
  assert.equal(r.ok === false && r.retryable, true);
  assert.equal(f.calls.length, 0);
});

test('E-SYNC: queue marks 4xx item needs_attention, keeps retryable waiting, never drops', async () => {
  const q = new OfflineQueue();
  q.enqueue({ accountUid: 'u', institutionId: INST, kind: 'chanda_record', payload: {} });
  const waiting = await q.syncPending('u', INST, createApiSender(base(fakeFetch(503).impl)));
  assert.equal(waiting[0].status, 'waiting');
  const attn = await q.syncPending(
    'u',
    INST,
    createApiSender(base(fakeFetch(422, { code: 'VALIDATION_FAILED' }).impl)),
  );
  assert.equal(attn[0].status, 'needs_attention');
  assert.equal(attn[0].reason, 'VALIDATION_FAILED');
});
