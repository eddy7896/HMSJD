import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.ts';
import { InMemoryPhase2Store } from '../src/repositories/phase2Repository.ts';
import { InMemoryBlobStore } from '../src/storage/blobStore.ts';

const MOSQUE_A = '11111111-1111-4111-8111-111111111111';
const MOSQUE_B = '22222222-2222-4222-8222-222222222222';
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);

async function setup(maxBytes = 5 * 1024 * 1024) {
  const phase2Store = new InMemoryPhase2Store();
  const blobStore = new InMemoryBlobStore();
  const app = await buildApp({
    nodeEnv: 'test',
    allowTestTokens: true,
    phase2Store,
    blobStore,
    billPhotoMaxBytes: maxBytes,
    lookupMembership: async (uid, institutionId) => {
      const roles: Record<string, { inst: string; role: 'treasurer' | 'committee' }> = {
        treas: { inst: MOSQUE_A, role: 'treasurer' },
        comm: { inst: MOSQUE_A, role: 'committee' },
        treasB: { inst: MOSQUE_B, role: 'treasurer' },
      };
      const m = roles[uid];
      if (!m || m.inst !== institutionId) return null;
      return { institutionId, appUserId: `u-${uid}`, role: m.role, canApproveVouchers: true, active: true };
    },
  });
  return { app, phase2Store, blobStore };
}

const auth = (uid: string, inst: string, extra: Record<string, string> = {}) => ({
  authorization: `Bearer test:${uid}`,
  'x-institution-id': inst,
  ...extra,
});

test('P2-3 / E-PRIV: a treasurer uploads a photo once; a retry with the same key returns the same reference', async () => {
  const { app, phase2Store } = await setup();
  try {
    const first = await app.inject({
      method: 'POST',
      url: '/api/v1/bill-photos',
      headers: auth('treas', MOSQUE_A, { 'content-type': 'image/jpeg', 'idempotency-key': 'k1' }),
      payload: JPEG,
    });
    assert.equal(first.statusCode, 201);
    const ref = first.json().billPhoto.ref;
    assert.ok(typeof ref === 'string' && ref.length > 10);
    assert.equal(first.json().billPhoto.sizeBytes, JPEG.length);

    const retry = await app.inject({
      method: 'POST',
      url: '/api/v1/bill-photos',
      headers: auth('treas', MOSQUE_A, { 'content-type': 'image/jpeg', 'idempotency-key': 'k1' }),
      payload: JPEG,
    });
    assert.equal(retry.statusCode, 200);
    assert.equal(retry.json().billPhoto.ref, ref);
    assert.ok(phase2Store.audits.some((a) => a.action === 'bill_photo.upload'));
    assert.equal(phase2Store.audits.filter((a) => a.action === 'bill_photo.upload').length, 1);
  } finally {
    await app.close();
  }
});

test('P2-3: only real images under the size limit are accepted, and an idempotency key is required', async () => {
  const { app } = await setup(1000);
  try {
    const h = (extra: Record<string, string>) => auth('treas', MOSQUE_A, extra);
    const noKey = await app.inject({
      method: 'POST',
      url: '/api/v1/bill-photos',
      headers: h({ 'content-type': 'image/jpeg' }),
      payload: JPEG,
    });
    assert.equal(noKey.statusCode, 400);
    assert.equal(noKey.json().code, 'IDEMPOTENCY_KEY_REQUIRED');

    const fake = await app.inject({
      method: 'POST',
      url: '/api/v1/bill-photos',
      headers: h({ 'content-type': 'image/jpeg', 'idempotency-key': 'k2' }),
      payload: Buffer.from('<script>alert(1)</script>'),
    });
    assert.equal(fake.statusCode, 415);
    assert.equal(fake.json().code, 'UNSUPPORTED_MEDIA_TYPE');

    const pdf = await app.inject({
      method: 'POST',
      url: '/api/v1/bill-photos',
      headers: h({ 'content-type': 'application/pdf', 'idempotency-key': 'k3' }),
      payload: Buffer.from('%PDF-1.4'),
    });
    assert.equal(pdf.statusCode, 415);

    const big = await app.inject({
      method: 'POST',
      url: '/api/v1/bill-photos',
      headers: h({ 'content-type': 'image/jpeg', 'idempotency-key': 'k4' }),
      payload: Buffer.concat([JPEG, Buffer.alloc(2000)]),
    });
    assert.equal(big.statusCode, 413);
    assert.equal(big.json().code, 'FILE_TOO_LARGE');
  } finally {
    await app.close();
  }
});

test('E-PRIV / E-TEN / E-RBAC: only roles that see names can open a photo, only in their own mosque', async () => {
  const { app } = await setup();
  try {
    const up = await app.inject({
      method: 'POST',
      url: '/api/v1/bill-photos',
      headers: auth('treas', MOSQUE_A, { 'content-type': 'image/jpeg', 'idempotency-key': 'k5' }),
      payload: JPEG,
    });
    const ref = up.json().billPhoto.ref;

    const ok = await app.inject({ method: 'GET', url: `/api/v1/bill-photos/${ref}`, headers: auth('treas', MOSQUE_A) });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.headers['content-type'], 'image/jpeg');
    assert.deepEqual(Buffer.from(ok.rawPayload), JPEG);
    assert.equal(ok.headers['cache-control'], 'private, no-store');
    assert.equal(ok.headers['x-content-type-options'], 'nosniff');

    const committee = await app.inject({
      method: 'GET',
      url: `/api/v1/bill-photos/${ref}`,
      headers: auth('comm', MOSQUE_A),
    });
    assert.equal(committee.statusCode, 403);

    const otherMosque = await app.inject({
      method: 'GET',
      url: `/api/v1/bill-photos/${ref}`,
      headers: auth('treasB', MOSQUE_B),
    });
    assert.equal(otherMosque.statusCode, 404);

    const anon = await app.inject({ method: 'GET', url: `/api/v1/bill-photos/${ref}` });
    assert.equal(anon.statusCode, 401);

    const missing = await app.inject({
      method: 'GET',
      url: '/api/v1/bill-photos/does-not-exist',
      headers: auth('treas', MOSQUE_A),
    });
    assert.equal(missing.statusCode, 404);
  } finally {
    await app.close();
  }
});

test('E-PRIV: committee members cannot upload; same image from two mosques stays separate', async () => {
  const { app } = await setup();
  try {
    const denied = await app.inject({
      method: 'POST',
      url: '/api/v1/bill-photos',
      headers: auth('comm', MOSQUE_A, { 'content-type': 'image/jpeg', 'idempotency-key': 'k6' }),
      payload: JPEG,
    });
    assert.equal(denied.statusCode, 403);

    const a = await app.inject({
      method: 'POST',
      url: '/api/v1/bill-photos',
      headers: auth('treas', MOSQUE_A, { 'content-type': 'image/jpeg', 'idempotency-key': 'same' }),
      payload: JPEG,
    });
    const b = await app.inject({
      method: 'POST',
      url: '/api/v1/bill-photos',
      headers: auth('treasB', MOSQUE_B, { 'content-type': 'image/jpeg', 'idempotency-key': 'same' }),
      payload: JPEG,
    });
    assert.equal(a.statusCode, 201);
    assert.equal(b.statusCode, 201);
    assert.notEqual(a.json().billPhoto.ref, b.json().billPhoto.ref);
  } finally {
    await app.close();
  }
});
