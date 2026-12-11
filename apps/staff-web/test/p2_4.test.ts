import assert from 'node:assert/strict';
import test from 'node:test';
import { createApiSender } from '../src/offline/apiSender.ts';
import type { Session } from '../src/offline/session.ts';
import { OfflineQueue } from '../src/offline/syncQueue.ts';
import {
  buildVoucherPayload,
  canDecideVouchers,
  decideVoucher,
  decisionMessage,
  listVouchers,
  statusLabel,
  WELFARE_PURPOSES,
} from '../src/offline/voucher.ts';

const base = {
  fundCode: 'general',
  rupees: '1200.50',
  purpose: 'Electricity bill',
  isWelfare: false,
  beneficiaryName: '',
  billPhotoRef: 'bill-001',
  paid: false,
  businessDate: '2026-12-11',
};
const session: Session = { uid: 'u1', token: 'tok', institutionId: 'inst-1', role: 'president' };

function fakeFetch(status: number, body: unknown) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

test('E-FIN: voucher amount becomes integer paise; bad amounts are rejected', () => {
  const ok = buildVoucherPayload(base);
  assert.equal(ok.ok && ok.payload.amountPaise, 120050);
  assert.deepEqual(buildVoucherPayload({ ...base, rupees: '12.345' }), { ok: false, code: 'INVALID_MONEY' });
  assert.deepEqual(buildVoucherPayload({ ...base, rupees: '0' }), { ok: false, code: 'INVALID_MONEY' });
});

test('E-VCH: purpose and bill photo are required; welfare purpose must come from the fixed list', () => {
  assert.deepEqual(buildVoucherPayload({ ...base, purpose: ' ' }), { ok: false, code: 'PURPOSE_REQUIRED' });
  assert.deepEqual(buildVoucherPayload({ ...base, billPhotoRef: '' }), { ok: false, code: 'BILL_PHOTO_REQUIRED' });
  assert.deepEqual(buildVoucherPayload({ ...base, isWelfare: true, purpose: 'misc' }), {
    ok: false,
    code: 'INVALID_WELFARE_PURPOSE',
  });
  const w = buildVoucherPayload({ ...base, isWelfare: true, purpose: WELFARE_PURPOSES[0], beneficiaryName: 'A' });
  assert.equal(w.ok && w.payload.isWelfare, true);
});

test('E-VCH: statuses read in plain words and a paid-then-rejected voucher is flagged', () => {
  assert.equal(statusLabel('awaiting_approval'), 'Awaiting approval');
  assert.equal(statusLabel('approved'), 'Approved');
  assert.match(statusLabel('rejected_paid_flagged'), /paid/i);
});

test('E-RBAC: only roles with the approve right see approve buttons; committee needs the grant', () => {
  assert.equal(canDecideVouchers('president', false), true);
  assert.equal(canDecideVouchers('treasurer', false), false);
  assert.equal(canDecideVouchers('committee', false), false);
  assert.equal(canDecideVouchers('committee', true), true);
  assert.equal(canDecideVouchers('public', true), false);
});

test('E-VCH: server refusals are shown as plain sentences, including self-approval', () => {
  assert.match(decisionMessage('SELF_APPROVAL_FORBIDDEN'), /own/i);
  assert.match(decisionMessage('ALREADY_APPROVED'), /already/i);
  assert.match(decisionMessage('VOUCHER_NOT_AWAITING_APPROVAL'), /no longer/i);
  assert.match(decisionMessage('SOMETHING_ELSE'), /SOMETHING_ELSE/);
});

test('E-VCH: decide posts to the voucher route with the institution header and returns the server voucher', async () => {
  const f = fakeFetch(200, { voucher: { id: 'v1', status: 'approved' } });
  const r = await decideVoucher('https://api.test', session, 'v1', 'approved', undefined, f.impl);
  assert.deepEqual(r, { ok: true, voucher: { id: 'v1', status: 'approved' } });
  assert.equal(f.calls[0].url, 'https://api.test/api/v1/vouchers/v1/decide');
  const h = f.calls[0].init.headers as Record<string, string>;
  assert.equal(h['x-institution-id'], 'inst-1');
  assert.equal(JSON.parse(String(f.calls[0].init.body)).decision, 'approved');
  const denied = await decideVoucher(
    'https://api.test',
    session,
    'v1',
    'approved',
    undefined,
    fakeFetch(403, { code: 'SELF_APPROVAL_FORBIDDEN' }).impl,
  );
  assert.deepEqual(denied, { ok: false, reason: 'SELF_APPROVAL_FORBIDDEN' });
});

test('E-VCH: list returns vouchers; a signed-out session never calls the network', async () => {
  const f = fakeFetch(200, { vouchers: [{ id: 'v1', status: 'awaiting_approval' }] });
  const r = await listVouchers('https://api.test', session, f.impl);
  assert.equal(r.ok && r.vouchers.length, 1);
  const g = fakeFetch(200, {});
  const out = await listVouchers('https://api.test', { ...session, institutionId: null }, g.impl);
  assert.deepEqual(out, { ok: false, reason: 'SIGNED_OUT' });
  assert.equal(g.calls.length, 0);
});

test('E-SYNC: a voucher queues offline and is sent to /vouchers with its idempotency key', async () => {
  const q = new OfflineQueue();
  const built = buildVoucherPayload(base);
  assert.equal(built.ok, true);
  if (!built.ok) return;
  q.enqueue({ accountUid: 'u1', institutionId: 'inst-1', kind: 'voucher_create', payload: built.payload });
  const f = fakeFetch(201, {});
  const result = await q.syncPending(
    'u1',
    'inst-1',
    createApiSender({ baseUrl: 'https://api.test', getToken: async () => 't', fetchImpl: f.impl }),
  );
  assert.equal(result[0].status, 'synced');
  assert.equal(f.calls[0].url, 'https://api.test/api/v1/vouchers');
  assert.equal((f.calls[0].init.headers as Record<string, string>)['Idempotency-Key'], result[0].clientEventId);
});
