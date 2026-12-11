import assert from 'node:assert/strict';
import test from 'node:test';
import { createApiSender } from '../src/offline/apiSender.ts';
import { createMemoryVault, MAX_PHOTO_BYTES, validatePhoto } from '../src/offline/photoVault.ts';
import { OfflineQueue } from '../src/offline/syncQueue.ts';
import { buildVoucherPayload, fetchBillPhoto } from '../src/offline/voucher.ts';

const INST = 'inst-1';
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const baseVoucher = {
  fundCode: 'general',
  rupees: '250',
  purpose: 'Repairs',
  isWelfare: false,
  beneficiaryName: '',
  billPhotoRef: '',
  paid: false,
  businessDate: '2026-12-11',
};

type Call = { url: string; init: RequestInit };
function router(handlers: Array<(url: string, init: RequestInit) => Response | undefined>) {
  const calls: Call[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    for (const h of handlers) {
      const r = h(url, init);
      if (r) return r;
    }
    return new Response('{}', { status: 404 });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

test('E-PRIV: the photo is stored encrypted and only the right PIN opens it', async () => {
  const vault = createMemoryVault();
  await vault.put('p1', '1234', JPEG, 'image/jpeg');
  const raw = vault.rawFor('p1');
  assert.ok(raw && !JSON.stringify(raw).includes('/9j/')); // not plain base64 of a JPEG header
  const back = await vault.get('p1', '1234');
  assert.deepEqual(back && [...back.bytes], [...JPEG]);
  assert.equal(back?.contentType, 'image/jpeg');
  await assert.rejects(() => vault.get('p1', '9999'));
  await vault.remove('p1');
  assert.equal(await vault.get('p1', '1234'), null);
});

test('P2-3: phone-side checks mirror the server (type and 5 MB)', () => {
  assert.deepEqual(validatePhoto('image/jpeg', 1000), { ok: true });
  assert.deepEqual(validatePhoto('application/pdf', 1000), { ok: false, code: 'UNSUPPORTED_MEDIA_TYPE' });
  assert.deepEqual(validatePhoto('image/png', MAX_PHOTO_BYTES + 1), { ok: false, code: 'FILE_TOO_LARGE' });
  assert.deepEqual(validatePhoto('image/png', 0), { ok: false, code: 'FILE_TOO_LARGE' });
});

test('E-VCH: a voucher needs a typed bill reference or a captured photo', () => {
  assert.deepEqual(buildVoucherPayload(baseVoucher), { ok: false, code: 'BILL_PHOTO_REQUIRED' });
  const withPhoto = buildVoucherPayload({ ...baseVoucher, billPhotoLocalId: 'p1' });
  assert.equal(withPhoto.ok && withPhoto.payload.billPhotoLocalId, 'p1');
  const typed = buildVoucherPayload({ ...baseVoucher, billPhotoRef: 'bill-9' });
  assert.equal(typed.ok && typed.payload.billPhotoRef, 'bill-9');
});

test('E-SYNC: a queued voucher uploads its photo first, then posts the voucher with the returned reference', async () => {
  const vault = createMemoryVault();
  await vault.put('p1', '1234', JPEG, 'image/jpeg');
  const q = new OfflineQueue();
  const built = buildVoucherPayload({ ...baseVoucher, billPhotoLocalId: 'p1' });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  q.enqueue({ accountUid: 'u', institutionId: INST, kind: 'voucher_create', payload: built.payload });
  const r = router([
    (url) =>
      url.endsWith('/bill-photos')
        ? new Response(JSON.stringify({ billPhoto: { ref: 'REF123' } }), { status: 201 })
        : undefined,
    (url) => (url.endsWith('/vouchers') ? new Response('{}', { status: 201 }) : undefined),
  ]);
  const sender = createApiSender({
    baseUrl: 'https://api.test',
    getToken: async () => 't',
    fetchImpl: r.impl,
    vault,
    getPin: () => '1234',
  });
  const out = await q.syncPending('u', INST, sender);
  assert.equal(out[0].status, 'synced');
  assert.deepEqual(
    r.calls.map((c) => c.url.replace('https://api.test', '')),
    ['/api/v1/bill-photos', '/api/v1/vouchers'],
  );
  const photoHeaders = r.calls[0].init.headers as Record<string, string>;
  assert.equal(photoHeaders['Idempotency-Key'], 'photo-p1');
  assert.equal(photoHeaders['content-type'], 'image/jpeg');
  const sent = JSON.parse(String(r.calls[1].init.body));
  assert.equal(sent.billPhotoRef, 'REF123');
  assert.equal('billPhotoLocalId' in sent, false);
  assert.equal(await vault.get('p1', '1234'), null, 'photo removed from the phone after the voucher is saved');
});

test('E-SYNC: if the voucher call fails after the photo went up, the retry reuses the same photo key and nothing is lost', async () => {
  const vault = createMemoryVault();
  await vault.put('p1', '1234', JPEG, 'image/jpeg');
  const q = new OfflineQueue();
  const built = buildVoucherPayload({ ...baseVoucher, billPhotoLocalId: 'p1' });
  if (!built.ok) throw new Error('payload');
  q.enqueue({ accountUid: 'u', institutionId: INST, kind: 'voucher_create', payload: built.payload });
  let voucherStatus = 503;
  const r = router([
    (url) =>
      url.endsWith('/bill-photos')
        ? new Response(JSON.stringify({ billPhoto: { ref: 'REF123' } }), { status: 201 })
        : undefined,
    (url) => (url.endsWith('/vouchers') ? new Response('{}', { status: voucherStatus }) : undefined),
  ]);
  const sender = createApiSender({
    baseUrl: 'https://api.test',
    getToken: async () => 't',
    fetchImpl: r.impl,
    vault,
    getPin: () => '1234',
  });
  const first = await q.syncPending('u', INST, sender);
  assert.equal(first[0].status, 'waiting');
  assert.ok(await vault.get('p1', '1234'), 'photo kept for the retry');
  voucherStatus = 201;
  const second = await q.syncPending('u', INST, sender);
  assert.equal(second[0].status, 'synced');
  const photoKeys = r.calls
    .filter((c) => c.url.endsWith('/bill-photos'))
    .map((c) => (c.init.headers as Record<string, string>)['Idempotency-Key']);
  assert.deepEqual(photoKeys, ['photo-p1', 'photo-p1']);
});

test('E-SYNC: a missing photo or a locked phone is reported, not guessed', async () => {
  const q = new OfflineQueue();
  const built = buildVoucherPayload({ ...baseVoucher, billPhotoLocalId: 'gone' });
  if (!built.ok) throw new Error('payload');
  q.enqueue({ accountUid: 'u', institutionId: INST, kind: 'voucher_create', payload: built.payload });
  const r = router([]);
  const out = await q.syncPending(
    'u',
    INST,
    createApiSender({
      baseUrl: 'https://api.test',
      getToken: async () => 't',
      fetchImpl: r.impl,
      vault: createMemoryVault(),
      getPin: () => '1234',
    }),
  );
  assert.equal(out[0].status, 'needs_attention');
  assert.equal(out[0].reason, 'PHOTO_MISSING');
  assert.equal(r.calls.length, 0);

  const q2 = new OfflineQueue();
  q2.enqueue({ accountUid: 'u', institutionId: INST, kind: 'voucher_create', payload: built.payload });
  const locked = await q2.syncPending(
    'u',
    INST,
    createApiSender({
      baseUrl: 'https://api.test',
      getToken: async () => 't',
      fetchImpl: r.impl,
      vault: createMemoryVault(),
      getPin: () => null,
    }),
  );
  assert.equal(locked[0].status, 'waiting');
});

test('E-PRIV: fetching a bill photo returns a blob, or the server code when refused', async () => {
  const session = { uid: 'u', token: 't', institutionId: INST, role: 'treasurer' };
  const ok = router([
    () => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'image/jpeg' } }),
  ]);
  const r = await fetchBillPhoto('https://api.test', session, 'REF', ok.impl);
  assert.equal(r.ok && r.blob.size, 3);
  assert.equal(ok.calls[0].url, 'https://api.test/api/v1/bill-photos/REF');
  const denied = router([() => new Response(JSON.stringify({ code: 'FORBIDDEN' }), { status: 403 })]);
  assert.deepEqual(await fetchBillPhoto('https://api.test', session, 'REF', denied.impl), {
    ok: false,
    reason: 'FORBIDDEN',
  });
});
