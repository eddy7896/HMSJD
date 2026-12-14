import assert from 'node:assert/strict';
import test from 'node:test';
import { createApiSender } from '../src/offline/apiSender.ts';
import { buildCashCountPayload, listCashCounts, normalizeStrokes, strokesToPath } from '../src/offline/cashCount.ts';
import { buildShareableReceiptText, formatDateWithHijri } from '../src/offline/receiptAndHijri.ts';
import type { Session } from '../src/offline/session.ts';
import { canChangeSettings, fetchSettings, saveSettings } from '../src/offline/settings.ts';
import { OfflineQueue } from '../src/offline/syncQueue.ts';
import {
  buildVoucherChanges,
  canRecordMoneyReturned,
  canReviseVoucher,
  getVoucherDetail,
  recordMoneyReturned,
  reviseVoucher,
} from '../src/offline/voucher.ts';

const session: Session = { uid: 'u1', token: 'tok', institutionId: 'inst-1', role: 'treasurer' };

function fakeFetch(status: number, body: unknown) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

test('L-2: the Hijri date shifts by the mosque adjustment and never by more than a day', () => {
  const plain = formatDateWithHijri('2026-12-11', 'en');
  const later = formatDateWithHijri('2026-12-11', 'en', 1);
  const earlier = formatDateWithHijri('2026-12-11', 'en', -1);
  const ignored = formatDateWithHijri('2026-12-11', 'en', 5);
  assert.ok(plain.startsWith('2026-12-11 ('));
  assert.notEqual(later, plain);
  assert.notEqual(earlier, plain);
  assert.notEqual(earlier, later);
  assert.equal(ignored, plain, 'an out-of-range adjustment is ignored');
  assert.equal(formatDateWithHijri('not-a-date', 'en', 1), 'not-a-date');
});

test('H-6: a receipt says Pending sync until the server number arrives, and uses the adjusted Hijri date', () => {
  const input = {
    mosqueName: 'Test Masjid',
    householdHead: 'Karim',
    amountPaise: 150000,
    fundCode: 'general',
    businessDate: '2026-12-11',
    locale: 'en' as const,
  };
  assert.match(buildShareableReceiptText(input), /Receipt: Pending sync/);
  const after = buildShareableReceiptText({ ...input, receiptNumber: 'HMSJD-202612-0007', hijriAdjustDays: 1 });
  assert.match(after, /Receipt: HMSJD-202612-0007/);
  assert.ok(after.includes(formatDateWithHijri('2026-12-11', 'en', 1)));
});

test('E-SYNC: the queue keeps the receipt number the server issued, and local-only fields are never sent', async () => {
  const f = fakeFetch(201, { entry: { id: 'e1', receiptNumber: 'HMSJD-202612-0001' } });
  const sender = createApiSender({ baseUrl: 'https://api.test', getToken: async () => 'tok', fetchImpl: f.impl });
  const queue = new OfflineQueue();
  const item = queue.enqueue({
    accountUid: 'u',
    institutionId: 'inst-1',
    kind: 'chanda_record',
    payload: {
      fundCode: 'general',
      entryKind: 'chanda',
      amountPaise: 5000,
      businessDate: '2026-12-11',
      localReceiptHeadName: 'Karim',
    },
  });
  const [synced] = await queue.syncPending('u', 'inst-1', sender);
  assert.equal(synced.id, item.id);
  assert.equal(synced.status, 'synced');
  assert.equal(synced.receiptNumber, 'HMSJD-202612-0001');
  const sent = JSON.parse(String(f.calls[0].init.body)) as Record<string, unknown>;
  assert.equal('localReceiptHeadName' in sent, false);
  assert.equal(sent.amountPaise, 5000);
});

test('V-4: settings are read by anyone signed in, written only by the president', async () => {
  const read = fakeFetch(200, { settings: { hijriAdjustDays: 1, voucherThresholdPaise: 300000 } });
  const r = await fetchSettings('https://api.test', session, read.impl);
  assert.deepEqual(r.ok && r.settings, { hijriAdjustDays: 1, voucherThresholdPaise: 300000 });
  const denied = fakeFetch(403, { code: 'FORBIDDEN' });
  assert.deepEqual(await saveSettings('https://api.test', session, { hijriAdjustDays: 0 }, denied.impl), {
    ok: false,
    reason: 'FORBIDDEN',
  });
  assert.equal(canChangeSettings('president'), true);
  assert.equal(canChangeSettings('treasurer'), false);
  assert.equal(canChangeSettings('committee'), false);
  assert.equal(canChangeSettings(undefined), false);
});

test('V-7: only the fields that changed are sent, and bad edits are refused before sending', () => {
  const current = { amountPaise: 120000, purpose: 'repairs', isWelfare: false, beneficiaryName: 'Payee' };
  const same = { rupees: '1200', purpose: 'repairs', isWelfare: false, beneficiaryName: 'Payee' };
  assert.deepEqual(buildVoucherChanges(current, same), { ok: false, code: 'NOTHING_CHANGED' });
  assert.deepEqual(buildVoucherChanges(current, { ...same, rupees: '0' }), { ok: false, code: 'INVALID_MONEY' });
  assert.deepEqual(buildVoucherChanges(current, { ...same, purpose: ' ' }), { ok: false, code: 'PURPOSE_REQUIRED' });
  assert.deepEqual(buildVoucherChanges(current, { ...same, isWelfare: true }), {
    ok: false,
    code: 'INVALID_WELFARE_PURPOSE',
  });
  assert.deepEqual(buildVoucherChanges(current, { ...same, rupees: '1500.50', beneficiaryName: '' }), {
    ok: true,
    changes: { amountPaise: 150050, beneficiaryName: null },
  });
});

test('V-6 / V-7: edit and money-returned buttons only show where the rules allow them', () => {
  assert.equal(canReviseVoucher({ paid: false, status: 'awaiting_approval' }, 'treasurer'), true);
  assert.equal(canReviseVoucher({ paid: false, status: 'rejected' }, 'treasurer'), true);
  assert.equal(canReviseVoucher({ paid: true, status: 'awaiting_approval' }, 'treasurer'), false);
  assert.equal(canReviseVoucher({ paid: false, status: 'approved' }, 'treasurer'), false);
  assert.equal(canReviseVoucher({ paid: false, status: 'awaiting_approval' }, 'president'), false);
  assert.equal(canRecordMoneyReturned({ status: 'rejected_paid_flagged' }, 'treasurer'), true);
  assert.equal(canRecordMoneyReturned({ status: 'rejected' }, 'treasurer'), false);
  assert.equal(canRecordMoneyReturned({ status: 'rejected_paid_flagged' }, 'committee'), false);
});

test('V-6 / V-7: detail, revise and money-returned call the right routes with the right headers', async () => {
  const d = fakeFetch(200, { voucher: { id: 'v1' }, approvals: [], approvedCount: 0 });
  const detail = await getVoucherDetail('https://api.test', session, 'v 1', d.impl);
  assert.ok(detail.ok && detail.detail.approvedCount === 0);
  assert.equal(d.calls[0].url, 'https://api.test/api/v1/vouchers/v%201');

  const p = fakeFetch(200, { voucher: { id: 'v1', version: 2 } });
  await reviseVoucher('https://api.test', session, 'v1', { amountPaise: 5 }, p.impl);
  assert.equal(p.calls[0].init.method, 'PATCH');
  assert.equal(p.calls[0].init.body, JSON.stringify({ amountPaise: 5 }));

  const m = fakeFetch(200, { voucher: { id: 'v1', status: 'rejected' } });
  await recordMoneyReturned('https://api.test', session, 'v1', '2026-12-12', m.impl);
  const headers = m.calls[0].init.headers as Record<string, string>;
  assert.equal(headers['Idempotency-Key'], 'money-returned-v1', 'the same key every time, so it reverses once');
  assert.equal(headers.Authorization, 'Bearer tok');
  assert.equal(headers['x-institution-id'], 'inst-1');

  const bad = fakeFetch(409, { code: 'VOUCHER_NOT_FLAGGED' });
  assert.deepEqual(await recordMoneyReturned('https://api.test', session, 'v1', '2026-12-12', bad.impl), {
    ok: false,
    reason: 'VOUCHER_NOT_FLAGGED',
  });
});

test('C-2: a drawn signature becomes small 0 to 1000 strokes, thinned and clamped; empty means none', () => {
  assert.equal(normalizeStrokes([], 300, 100), null);
  assert.equal(normalizeStrokes([[]], 300, 100), null);
  assert.equal(normalizeStrokes([[{ x: 1, y: 1 }]], 0, 100), null);
  const strokes = normalizeStrokes(
    [
      [
        { x: 0, y: 0 },
        { x: 150, y: 50 },
        { x: 400, y: 200 },
      ],
    ],
    300,
    100,
  );
  assert.deepEqual(strokes, [
    [
      [0, 0],
      [500, 500],
      [1000, 1000],
    ],
  ]);
  const long = normalizeStrokes([Array.from({ length: 2000 }, (_, i) => ({ x: i % 300, y: i % 100 }))], 300, 100);
  assert.ok(long && long[0].length <= 400);
  assert.equal(
    strokesToPath([
      [
        [1, 2],
        [3, 4],
      ],
      [[5, 6]],
    ]),
    'M1 2 L3 4 M5 6',
  );
});

test('C-2: signatures ride along with the cash count only when someone signed', () => {
  const base = {
    fundCode: 'general',
    sourceKind: 'jummah' as const,
    recorderName: 'Ali',
    witness1Name: 'Imran',
    witness2Name: 'Bilal',
    businessDate: '2026-12-11',
    counts: { 50000: 2 },
  };
  const without = buildCashCountPayload(base);
  assert.ok(without.ok && !('witnessSignatures' in without.payload));
  const empty = buildCashCountPayload({ ...base, witnessSignatures: { witness1: null, witness2: null } });
  assert.ok(empty.ok && !('witnessSignatures' in empty.payload));
  const signed = buildCashCountPayload({ ...base, witnessSignatures: { witness1: [[[1, 2]]], witness2: null } });
  assert.ok(signed.ok && signed.payload.witnessSignatures?.witness1?.[0][0][0] === 1);
});

test('C-1: the cash count history is fetched with the caller role and mosque', async () => {
  const f = fakeFetch(200, { cashCounts: [{ id: 'c1', totalPaise: 100000 }] });
  const r = await listCashCounts('https://api.test', session, f.impl);
  assert.ok(r.ok && r.cashCounts.length === 1);
  assert.equal(f.calls[0].url, 'https://api.test/api/v1/cash-counts');
  const denied = fakeFetch(403, { code: 'FORBIDDEN' });
  assert.deepEqual(await listCashCounts('https://api.test', session, denied.impl), { ok: false, reason: 'FORBIDDEN' });
});
