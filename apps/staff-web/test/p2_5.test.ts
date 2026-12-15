import assert from 'node:assert/strict';
import test from 'node:test';
import type { Session } from '../src/offline/session.ts';
import {
  buildTransferPayload,
  createTransfer,
  decideTransfer,
  DESTINATION_FUNDS,
  listTransfers,
  SOURCE_FUNDS,
  transferMessage,
  transferStatusLabel,
} from '../src/offline/transfer.ts';

const session: Session = { uid: 'u1', token: 'tok', institutionId: 'inst-1', role: 'treasurer' };
const base = {
  fromFundCode: 'general',
  toFundCode: 'property_income',
  rupees: '500',
  reason: 'Maintenance allocation',
  businessDate: '2026-12-11',
};

function fakeFetch(status: number, body: unknown) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

test('E-FIN: restricted funds are never offered as a source or a destination (ADR-0007, F-6)', () => {
  assert.deepEqual([...SOURCE_FUNDS].sort(), ['general', 'property_income']);
  for (const restricted of ['zakat', 'sadaqat', 'fitr', 'imdad', 'capital']) {
    assert.equal(SOURCE_FUNDS.includes(restricted), false);
    assert.equal(DESTINATION_FUNDS.includes(restricted), false);
  }
  assert.deepEqual([...DESTINATION_FUNDS].sort(), ['general', 'property_income']);
});

test('E-FIN: payload has integer paise, two different funds and a reason', () => {
  const ok = buildTransferPayload(base);
  assert.equal(ok.ok && ok.payload.amountPaise, 50000);
  assert.deepEqual(buildTransferPayload({ ...base, toFundCode: 'general' }), { ok: false, code: 'SAME_FUND' });
  assert.deepEqual(buildTransferPayload({ ...base, fromFundCode: 'zakat' }), {
    ok: false,
    code: 'RESTRICTED_FUND_TRANSFER',
  });
  assert.deepEqual(buildTransferPayload({ ...base, toFundCode: 'zakat' }), {
    ok: false,
    code: 'RESTRICTED_FUND_TRANSFER',
  });
  assert.deepEqual(buildTransferPayload({ ...base, rupees: 'abc' }), { ok: false, code: 'INVALID_MONEY' });
  assert.deepEqual(buildTransferPayload({ ...base, reason: '  ' }), { ok: false, code: 'REASON_REQUIRED' });
});

test('E-VCH: transfer wording covers the server refusals and status', () => {
  assert.match(transferMessage('RESTRICTED_FUND_TRANSFER'), /restricted/i);
  assert.match(transferMessage('NEGATIVE_BALANCE'), /enough/i);
  assert.match(transferMessage('SELF_APPROVAL_FORBIDDEN'), /own/i);
  assert.match(transferMessage('TRANSFER_NOT_AWAITING_APPROVAL'), /no longer/i);
  assert.match(transferMessage('X'), /X/);
  assert.equal(transferStatusLabel('awaiting_approval', 1, 2), 'Awaiting approval (1 of 2)');
  assert.equal(transferStatusLabel('approved', 2, 2), 'Approved');
});

test('E-API: create, list and decide call the transfer routes with the institution header', async () => {
  const c = fakeFetch(201, { transfer: { id: 't1' } });
  const built = buildTransferPayload(base);
  assert.equal(built.ok, true);
  if (!built.ok) return;
  const r = await createTransfer('https://api.test', session, built.payload, c.impl);
  assert.equal(r.ok, true);
  assert.equal(c.calls[0].url, 'https://api.test/api/v1/transfers');
  assert.equal((c.calls[0].init.headers as Record<string, string>)['x-institution-id'], 'inst-1');

  const l = await listTransfers('https://api.test', session, fakeFetch(200, { transfers: [{ id: 't1' }] }).impl);
  assert.equal(l.ok && l.transfers.length, 1);

  const d = fakeFetch(200, { transfer: { id: 't1', status: 'approved' } });
  await decideTransfer('https://api.test', session, 't1', 'approved', d.impl);
  assert.equal(d.calls[0].url, 'https://api.test/api/v1/transfers/t1/decide');

  const denied = await decideTransfer(
    'https://api.test',
    session,
    't1',
    'approved',
    fakeFetch(403, { code: 'SELF_APPROVAL_FORBIDDEN' }).impl,
  );
  assert.deepEqual(denied, { ok: false, reason: 'SELF_APPROVAL_FORBIDDEN' });
});

test('E-SYNC: transfers are online only, so a signed-out session sends nothing', async () => {
  const f = fakeFetch(201, {});
  const built = buildTransferPayload(base);
  if (!built.ok) throw new Error('payload');
  const r = await createTransfer('https://api.test', { ...session, institutionId: null }, built.payload, f.impl);
  assert.deepEqual(r, { ok: false, reason: 'SIGNED_OUT' });
  assert.equal(f.calls.length, 0);
});
