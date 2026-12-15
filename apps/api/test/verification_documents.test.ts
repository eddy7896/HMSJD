import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { buildApp } from '../src/app.ts';
import { InMemoryBlobStore } from '../src/storage/blobStore.ts';
import { InMemoryMemberStore } from '../src/repositories/memberRepository.ts';
import { InMemoryPhase2Store } from '../src/repositories/phase2Repository.ts';

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(120, 5)]);
const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(60, 3)]);
const auth = (uid: string, phone?: string, inst?: string) => ({
  authorization: `Bearer test:${uid}${phone ? `|${phone}` : ''}`,
  ...(inst ? { 'x-institution-id': inst } : {}),
});

async function setup(maxBytes = 5 * 1024 * 1024, blobStore?: InMemoryBlobStore) {
  const memberStore = new InMemoryMemberStore();
  const phase2Store = new InMemoryPhase2Store();
  const app = await buildApp({
    nodeEnv: 'test',
    allowTestTokens: true,
    memberStore,
    phase2Store,
    billPhotoMaxBytes: maxBytes,
    ...(blobStore ? { blobStore } : {}),
  });
  const register = async (uid: string, phone: string, name: string) => {
    const r = await app.inject({
      method: 'POST',
      url: '/api/v1/institutions',
      headers: auth(uid, phone),
      payload: { name, town: 'Pune' },
    });
    assert.equal(r.statusCode, 201, r.body);
    return r.json().institution.id as string;
  };
  const idA = await register('vd-pres-a', '+910000000031', 'Masjid Noor');
  const idB = await register('vd-pres-b', '+910000000032', 'Masjid Rahma');
  const upload = (
    uid: string,
    phone: string,
    inst: string,
    kind: string,
    body: Buffer,
    type = 'image/jpeg',
    key: string = randomUUID(),
  ) =>
    app.inject({
      method: 'POST',
      url: `/api/v1/verification/documents?kind=${kind}`,
      headers: { ...auth(uid, phone, inst), 'content-type': type, 'idempotency-key': key },
      payload: body,
    });
  return { app, memberStore, phase2Store, idA, idB, upload };
}

const A = ['vd-pres-a', '+910000000031'] as const;
const B = ['vd-pres-b', '+910000000032'] as const;

test('verification: president uploads a document and sees it listed without bytes', async () => {
  const { app, idA, upload } = await setup();
  try {
    const up = await upload(...A, idA, 'registration_certificate', JPEG);
    assert.equal(up.statusCode, 201, up.body);
    const doc = up.json().document;
    assert.equal(doc.kind, 'registration_certificate');
    const get = await app.inject({ method: 'GET', url: '/api/v1/verification', headers: auth(...A, idA) });
    assert.equal(get.statusCode, 200);
    const body = get.json();
    assert.equal(body.status, 'pending');
    assert.equal(body.submitted, false);
    assert.equal(body.submittedAt, null);
    assert.equal(body.documents.length, 1);
    assert.equal(body.documents[0].id, doc.id);
    assert.ok(!JSON.stringify(body).includes('blob'));
    const bytes = await app.inject({
      method: 'GET',
      url: `/api/v1/verification/documents/${doc.id}`,
      headers: auth(...A, idA),
    });
    assert.equal(bytes.statusCode, 200);
    assert.deepEqual(bytes.rawPayload, JPEG);
    assert.equal(bytes.headers['content-type'], 'image/jpeg');
    assert.equal(bytes.headers['content-disposition'], 'attachment');
    assert.equal(bytes.headers['x-content-type-options'], 'nosniff');
    assert.equal(bytes.headers['cache-control'], 'private, no-store');
  } finally {
    await app.close();
  }
});

test('verification: a pdf is accepted; unknown kind is 400; bad type 415; oversize 413', async () => {
  const { app, idA, upload } = await setup(1000);
  try {
    assert.equal((await upload(...A, idA, 'president_id', PDF, 'application/pdf')).statusCode, 201);
    assert.equal((await upload(...A, idA, 'passport', JPEG)).statusCode, 400);
    assert.equal((await upload(...A, idA, 'other', Buffer.from('hello world'), 'image/jpeg')).statusCode, 415);
    assert.equal((await upload(...A, idA, 'other', Buffer.from('hello'), 'text/plain')).statusCode, 415);
    assert.equal((await upload(...A, idA, 'other', Buffer.alloc(5000, 1))).statusCode, 413);
  } finally {
    await app.close();
  }
});

test('verification: only the president (manage_members); other roles get 403', async () => {
  const { app, memberStore, idA, upload } = await setup();
  try {
    const docId = (await upload(...A, idA, 'other', JPEG)).json().document.id;
    for (const [uid, role] of [
      ['vd-vp', 'vice_president'],
      ['vd-tr', 'treasurer'],
      ['vd-cm', 'committee'],
    ] as const) {
      const u = await memberStore.upsertUser(uid, null);
      await memberStore.upsertMembership({
        institutionId: idA,
        appUserId: u.id,
        role,
        canApproveVouchers: false,
      });
      assert.equal((await upload(uid, '', idA, 'other', JPEG)).statusCode, 403, role);
      const get = await app.inject({ method: 'GET', url: '/api/v1/verification', headers: auth(uid, undefined, idA) });
      assert.equal(get.statusCode, 403, role);
      const submit = await app.inject({
        method: 'POST',
        url: '/api/v1/verification/submit',
        headers: auth(uid, undefined, idA),
        payload: {},
      });
      assert.equal(submit.statusCode, 403, role);
      const fetched = await app.inject({
        method: 'GET',
        url: `/api/v1/verification/documents/${docId}`,
        headers: auth(uid, undefined, idA),
      });
      assert.equal(fetched.statusCode, 403, role);
    }
  } finally {
    await app.close();
  }
});

test('verification: another masjid cannot list or fetch a document', async () => {
  const { app, idA, idB, upload } = await setup();
  try {
    const doc = (await upload(...A, idA, 'other', JPEG)).json().document;
    const own = await app.inject({
      method: 'GET',
      url: `/api/v1/verification/documents/${doc.id}`,
      headers: auth(...A, idA),
    });
    assert.equal(own.statusCode, 200);
    assert.deepEqual(own.rawPayload, JPEG);
    const list = await app.inject({ method: 'GET', url: '/api/v1/verification', headers: auth(...B, idB) });
    assert.equal(list.json().documents.length, 0);
    const fetchB = await app.inject({
      method: 'GET',
      url: `/api/v1/verification/documents/${doc.id}`,
      headers: auth(...B, idB),
    });
    assert.equal(fetchB.statusCode, 404);
    // B's president cannot act on A by naming A.
    const cross = await app.inject({ method: 'GET', url: '/api/v1/verification', headers: auth(...B, idA) });
    assert.ok([401, 403, 404].includes(cross.statusCode));
  } finally {
    await app.close();
  }
});

test('verification: submit needs a document, then records submittedAt', async () => {
  const { app, idA, upload } = await setup();
  try {
    const none = await app.inject({
      method: 'POST',
      url: '/api/v1/verification/submit',
      headers: auth(...A, idA),
      payload: {},
    });
    assert.equal(none.statusCode, 409);
    assert.equal(none.json().code, 'NO_DOCUMENTS');
    await upload(...A, idA, 'registration_certificate', JPEG);
    const ok = await app.inject({
      method: 'POST',
      url: '/api/v1/verification/submit',
      headers: auth(...A, idA),
      payload: {},
    });
    assert.equal(ok.statusCode, 200, ok.body);
    const get = (await app.inject({ method: 'GET', url: '/api/v1/verification', headers: auth(...A, idA) })).json();
    assert.equal(get.submitted, true);
    assert.ok(get.submittedAt);
  } finally {
    await app.close();
  }
});

test('verification: a rejected masjid sees the reason, uploads again; a verified one is refused', async () => {
  const { app, memberStore, idA, upload } = await setup();
  try {
    await upload(...A, idA, 'other', JPEG);
    await memberStore.setInstitutionStatus(idA, 'rejected', 'Certificate unreadable', 'admin');
    const get = (await app.inject({ method: 'GET', url: '/api/v1/verification', headers: auth(...A, idA) })).json();
    assert.equal(get.status, 'rejected');
    assert.equal(get.statusReason, 'Certificate unreadable');
    assert.equal((await upload(...A, idA, 'registration_certificate', JPEG)).statusCode, 201);
    const sub = await app.inject({
      method: 'POST',
      url: '/api/v1/verification/submit',
      headers: auth(...A, idA),
      payload: {},
    });
    assert.equal(sub.statusCode, 200);
    await memberStore.setInstitutionStatus(idA, 'verified', null, 'admin');
    const refused = await upload(...A, idA, 'other', JPEG);
    assert.equal(refused.statusCode, 409);
    assert.equal(refused.json().code, 'ALREADY_VERIFIED');
  } finally {
    await app.close();
  }
});

test('verification: documents never appear in memberships or a published public report; audit has no contents', async () => {
  const { app, memberStore, phase2Store, idA, upload } = await setup();
  try {
    await upload(...A, idA, 'president_id', JPEG);
    const mem = await app.inject({ method: 'GET', url: '/api/v1/me/memberships', headers: auth(...A) });
    assert.equal(mem.statusCode, 200);
    assert.equal(mem.json().memberships.length, 1);
    assert.ok(!/document|president_id|blob|verification/i.test(mem.body));
    await memberStore.setInstitutionStatus(idA, 'verified', null, 'admin');
    const pubish = await app.inject({
      method: 'POST',
      url: '/api/v1/reports/2026-11/publish',
      headers: auth(...A, idA),
      payload: {},
    });
    assert.equal(pubish.statusCode, 201, pubish.body);
    const pub = await app.inject({ method: 'GET', url: `/api/v1/public/reports/${idA}/2026-11` });
    assert.equal(pub.statusCode, 200);
    assert.ok(!/document|president_id|blob|verification/i.test(pub.body));
    const audits = phase2Store.audits.filter((a) => a.action === 'verification.document_upload');
    assert.equal(audits.length, 1);
    const text = JSON.stringify(audits[0]);
    assert.ok(!text.includes(JPEG.toString('base64')) && !text.includes(JPEG.toString('hex')));
    assert.deepEqual(Object.keys(audits[0].metadata ?? {}).sort(), ['byteSize', 'contentType', 'kind']);
  } finally {
    await app.close();
  }
});

test('verification: submit while verified is 409; submit writes an audit row', async () => {
  const { app, memberStore, phase2Store, idA, upload } = await setup();
  try {
    await upload(...A, idA, 'other', JPEG);
    const submit = () =>
      app.inject({ method: 'POST', url: '/api/v1/verification/submit', headers: auth(...A, idA), payload: {} });
    assert.equal((await submit()).statusCode, 200);
    const audits = phase2Store.audits.filter((a) => a.action === 'verification.submit');
    assert.equal(audits.length, 1);
    assert.equal(audits[0].institutionId, idA);
    await memberStore.setInstitutionStatus(idA, 'verified', null, 'admin');
    const again = await submit();
    assert.equal(again.statusCode, 409);
    assert.equal(again.json().code, 'ALREADY_VERIFIED');
  } finally {
    await app.close();
  }
});

test('verification: upload is idempotent per masjid and key', async () => {
  const { app, idA, idB, upload } = await setup();
  try {
    const noKey = await app.inject({
      method: 'POST',
      url: '/api/v1/verification/documents?kind=other',
      headers: { ...auth(...A, idA), 'content-type': 'image/jpeg' },
      payload: JPEG,
    });
    assert.equal(noKey.statusCode, 400);
    assert.equal(noKey.json().code, 'IDEMPOTENCY_KEY_REQUIRED');

    const first = await upload(...A, idA, 'other', JPEG, 'image/jpeg', 'key-1');
    const repeat = await upload(...A, idA, 'other', JPEG, 'image/jpeg', 'key-1');
    assert.equal(first.statusCode, 201);
    assert.equal(repeat.statusCode, 200);
    assert.equal(repeat.json().document.id, first.json().document.id);
    const other = await upload(...A, idA, 'other', JPEG, 'image/jpeg', 'key-2');
    assert.notEqual(other.json().document.id, first.json().document.id);
    const list = (await app.inject({ method: 'GET', url: '/api/v1/verification', headers: auth(...A, idA) })).json();
    assert.equal(list.documents.length, 2);

    const b = await upload(...B, idB, 'other', JPEG, 'image/jpeg', 'key-1');
    assert.equal(b.statusCode, 201);
    assert.notEqual(b.json().document.id, first.json().document.id);
  } finally {
    await app.close();
  }
});

test('verification: a retry after the blob is lost validates bytes before healing', async () => {
  class LossyBlobs extends InMemoryBlobStore {
    lost = false;
    puts = 0;
    override async put(key: string, bytes: Buffer, contentType: string) {
      this.puts += 1;
      return super.put(key, bytes, contentType);
    }
    override async get(key: string) {
      return this.lost ? null : super.get(key);
    }
  }
  const blobs = new LossyBlobs();
  const { app, idA, upload } = await setup(undefined, blobs);
  try {
    const first = await upload(...A, idA, 'other', JPEG, 'image/jpeg', 'heal-1');
    assert.equal(first.statusCode, 201);
    blobs.lost = true;
    const putsBefore = blobs.puts;
    const garbage = await upload(...A, idA, 'other', Buffer.from('<script>alert(1)</script>'), 'image/jpeg', 'heal-1');
    assert.equal(garbage.statusCode, 415);
    const wrongType = await upload(...A, idA, 'other', PDF, 'application/pdf', 'heal-1');
    assert.equal(wrongType.statusCode, 415);
    const empty = await upload(...A, idA, 'other', Buffer.alloc(0), 'image/jpeg', 'heal-1');
    assert.ok([400, 415].includes(empty.statusCode));
    assert.equal(blobs.puts, putsBefore);
    const ok = await upload(...A, idA, 'other', JPEG, 'image/jpeg', 'heal-1');
    assert.equal(ok.statusCode, 200);
    assert.equal(blobs.puts, putsBefore + 1);
  } finally {
    await app.close();
  }
});
