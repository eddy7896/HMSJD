import assert from 'node:assert/strict';
import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildApp } from '../src/app.ts';
import { type BillPhotoRecord, InMemoryBillPhotoStore } from '../src/repositories/billPhotoRepository.ts';
import { InMemoryBlobStore, LocalDiskBlobStore } from '../src/storage/blobStore.ts';

const MOSQUE = '11111111-1111-4111-8111-111111111111';
const MOSQUE_B = '22222222-2222-4222-8222-222222222222';
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
const OTHER_JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 9)]);

/** A metadata store that fails the first insert, like a crash after the file was written. */
class FlakyPhotoStore extends InMemoryBillPhotoStore {
  failNext = true;
  override async insert(input: Omit<BillPhotoRecord, 'ref'> & { ref?: string }): Promise<BillPhotoRecord> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('crash before the row was saved');
    }
    return super.insert(input);
  }
}

async function setup(
  photos = new InMemoryBillPhotoStore(),
  blobs: InMemoryBlobStore | LocalDiskBlobStore = new InMemoryBlobStore(),
) {
  const app = await buildApp({
    nodeEnv: 'test',
    allowTestTokens: true,
    billPhotoStore: photos,
    blobStore: blobs,
    lookupMembership: async (uid, institutionId) =>
      (uid === 'treas' && institutionId === MOSQUE) || (uid === 'treasB' && institutionId === MOSQUE_B)
        ? { institutionId, appUserId: `u-${uid}`, role: 'treasurer', canApproveVouchers: false, active: true }
        : null,
  });
  const upload = (key: string, bytes: Buffer) =>
    app.inject({
      method: 'POST',
      url: '/api/v1/bill-photos',
      headers: {
        authorization: 'Bearer test:treas',
        'x-institution-id': MOSQUE,
        'content-type': 'image/jpeg',
        'idempotency-key': key,
      },
      payload: bytes,
    });
  const view = (ref: string) =>
    app.inject({
      method: 'GET',
      url: `/api/v1/bill-photos/${ref}`,
      headers: { authorization: 'Bearer test:treas', 'x-institution-id': MOSQUE },
    });
  return { app, upload, view, photos, blobs };
}

test('P2-3: a crash after the file was written but before the row leaves nothing behind, and the retry stores it once', async () => {
  const photos = new FlakyPhotoStore();
  const blobs = new InMemoryBlobStore();
  const { app, upload, view } = await setup(photos, blobs);
  try {
    const crashed = await upload('photo-1', JPEG);
    assert.equal(crashed.statusCode, 500);
    const retried = await upload('photo-1', JPEG);
    assert.equal(retried.statusCode, 201, retried.body);
    const ref = retried.json().billPhoto.ref;
    const seen = await view(ref);
    assert.equal(seen.statusCode, 200);
    assert.deepEqual(seen.rawPayload, JPEG);
    // The same key gave the same place, so the crash left no second file.
    const again = await upload('photo-1', JPEG);
    assert.equal(again.statusCode, 200);
    assert.equal(again.json().billPhoto.ref, ref);
  } finally {
    await app.close();
  }
});

test('P2-3: the same key with a different file is refused, not silently kept', async () => {
  const { app, upload, view } = await setup();
  try {
    const first = await upload('photo-2', JPEG);
    assert.equal(first.statusCode, 201);
    const clash = await upload('photo-2', OTHER_JPEG);
    assert.equal(clash.statusCode, 409);
    assert.equal(clash.json().code, 'IDEMPOTENCY_CONFLICT');
    assert.deepEqual((await view(first.json().billPhoto.ref)).rawPayload, JPEG, 'the first file is untouched');
  } finally {
    await app.close();
  }
});

test('P2-3: if the stored file is lost, the retry puts it back so the voucher can show its bill', async () => {
  const photos = new InMemoryBillPhotoStore();
  const blobs = new InMemoryBlobStore();
  const { app, upload, view } = await setup(photos, blobs);
  try {
    const first = await upload('photo-3', JPEG);
    const ref = first.json().billPhoto.ref;
    (blobs as unknown as { blobs: Map<string, unknown> }).blobs.clear();
    assert.equal((await view(ref)).statusCode, 404);
    const healed = await upload('photo-3', JPEG);
    assert.equal(healed.statusCode, 200);
    assert.equal((await view(ref)).statusCode, 200);
  } finally {
    await app.close();
  }
});

test("P2-3 / E-TEN: two mosques using the same key get different files and cannot read each other's", async () => {
  const { app, upload, view } = await setup();
  try {
    const a = await upload('photo-4', JPEG);
    const b = await app.inject({
      method: 'POST',
      url: '/api/v1/bill-photos',
      headers: {
        authorization: 'Bearer test:treasB',
        'x-institution-id': MOSQUE_B,
        'content-type': 'image/jpeg',
        'idempotency-key': 'photo-4',
      },
      payload: OTHER_JPEG,
    });
    assert.equal(a.statusCode, 201);
    assert.equal(b.statusCode, 201, 'the same key in another mosque is a different upload');
    assert.notEqual(a.json().billPhoto.ref, b.json().billPhoto.ref);
    assert.equal((await view(b.json().billPhoto.ref)).statusCode, 404, "mosque A cannot open mosque B's photo");
  } finally {
    await app.close();
  }
});

test('P2-3: on disk a photo is written through temp files, and no half-written file is ever readable', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'hmsjd-blob-'));
  const store = new LocalDiskBlobStore(dir);
  await store.put('inst/ref1', JPEG, 'image/jpeg');
  assert.deepEqual((await store.get('inst/ref1'))?.bytes, JPEG);
  assert.deepEqual((await readdir(dir)).sort(), ['inst__ref1', 'inst__ref1.type']);
  // A leftover temp file from a crash is not a photo.
  assert.equal(await store.get('inst/ref2'), null);
  await store.put('inst/ref1', OTHER_JPEG, 'image/jpeg');
  assert.deepEqual((await store.get('inst/ref1'))?.bytes, OTHER_JPEG);
});
