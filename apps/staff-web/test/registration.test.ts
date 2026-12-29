import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canSeeVerification,
  canSubmitForReview,
  checkingStatusText,
  fetchVerification,
  MAX_DOCUMENT_BYTES,
  publicPageOnHold,
  resolveVerificationStatus,
  UploadKey,
  registerMasjid,
  registrationMessage,
  submitVerification,
  uploadVerificationDocument,
  verificationLabel,
  verificationMessage,
} from '../src/offline/registration.ts';
import { claimInvites, listMyMemberships, type Session } from '../src/offline/session.ts';

const IID = '11111111-1111-4111-8111-111111111111';
const signedIn: Session = { uid: 'u1', token: 'tok', institutionId: null };
const member: Session = { uid: 'u1', token: 'tok', institutionId: IID, role: 'president' };

function fakeFetch(status: number, body: unknown) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { impl, calls };
}
const hdr = (c: { init: RequestInit }) => c.init.headers as Record<string, string>;

test('register posts name and town with the token and no mosque header', async () => {
  const f = fakeFetch(201, { institution: { id: IID, name: 'Masjid Noor', status: 'pending' } });
  const r = await registerMasjid('https://api.test', signedIn, { name: ' Masjid Noor ', town: 'Pune' }, f.impl);
  assert.equal(r.ok, true);
  assert.equal(f.calls[0].url, 'https://api.test/api/v1/institutions');
  assert.equal(f.calls[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(String(f.calls[0].init.body)), { name: 'Masjid Noor', town: 'Pune' });
  assert.equal(hdr(f.calls[0]).Authorization, 'Bearer tok');
  assert.equal(hdr(f.calls[0])['x-institution-id'], undefined);
});

test('register surfaces ALREADY_MEMBER, INVITE_PENDING and a lost connection in plain words', async () => {
  for (const code of ['ALREADY_MEMBER', 'INVITE_PENDING', 'INVALID_NAME', 'INVALID_TOWN']) {
    const r = await registerMasjid(
      'https://api.test',
      signedIn,
      { name: 'Masjid', town: 'Pune' },
      fakeFetch(409, { code }).impl,
    );
    assert.deepEqual(r, { ok: false, reason: code });
    assert.doesNotMatch(registrationMessage(code, 'en'), /ALREADY_MEMBER|INVITE_PENDING/);
    assert.match(registrationMessage(code, 'ur'), /[؀-ۿ]/);
  }
  const offline = (async () => {
    throw new Error('x');
  }) as unknown as typeof fetch;
  const r = await registerMasjid('https://api.test', signedIn, { name: 'Masjid', town: 'Pune' }, offline);
  assert.deepEqual(r, { ok: false, reason: 'NETWORK' });
  assert.match(registrationMessage('NETWORK', 'en'), /internet/i);
});

test('memberships carry institutionStatus', async () => {
  const f = fakeFetch(200, {
    memberships: [{ institutionId: IID, role: 'president', institutionName: 'M', institutionStatus: 'pending' }],
  });
  const r = await listMyMemberships('https://api.test', signedIn, f.impl);
  assert.deepEqual(r, {
    ok: true,
    institutionId: IID,
    role: 'president',
    canApproveVouchers: false,
    institutionName: 'M',
    institutionStatus: 'pending',
  });
  const c = await claimInvites(
    'https://api.test',
    signedIn,
    fakeFetch(200, {
      memberships: [{ institutionId: IID, role: 'president', institutionName: 'M', institutionStatus: 'verified' }],
    }).impl,
  );
  assert.equal(c.ok && c.institutionStatus, 'verified');
});

test('fetchVerification and submit use the right URLs and surface NO_DOCUMENTS', async () => {
  const v = { status: 'pending', statusReason: null, submitted: false, submittedAt: null, documents: [] };
  const f = fakeFetch(200, v);
  const r = await fetchVerification('https://api.test', member, f.impl);
  assert.equal(f.calls[0].url, 'https://api.test/api/v1/verification');
  assert.equal(hdr(f.calls[0])['x-institution-id'], IID);
  assert.equal(r.ok && r.verification.status, 'pending');
  const s = fakeFetch(409, { code: 'NO_DOCUMENTS' });
  assert.deepEqual(await submitVerification('https://api.test', member, s.impl), { ok: false, reason: 'NO_DOCUMENTS' });
  assert.equal(s.calls[0].url, 'https://api.test/api/v1/verification/submit');
  assert.equal(s.calls[0].init.method, 'POST');
  assert.match(verificationMessage('NO_DOCUMENTS', 'en'), /document/i);
  assert.match(verificationMessage('NO_DOCUMENTS', 'ur'), /[؀-ۿ]/);
});

test('upload sends raw bytes, kind, file type and a stable Idempotency-Key', async () => {
  const f = fakeFetch(201, {
    document: { id: 'd1', kind: 'president_id', contentType: 'image/png', byteSize: 3, createdAt: 'x' },
  });
  const file = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
  const r = await uploadVerificationDocument('https://api.test', member, 'president_id', file, f.impl, 'key-1');
  assert.equal(r.ok, true);
  assert.equal(f.calls[0].url, 'https://api.test/api/v1/verification/documents?kind=president_id');
  assert.equal(hdr(f.calls[0])['content-type'], 'image/png');
  assert.equal(hdr(f.calls[0])['idempotency-key'], 'key-1');
  assert.equal(f.calls[0].init.body, file);
  // a retry with the same key sends the same key
  await uploadVerificationDocument('https://api.test', member, 'president_id', file, f.impl, 'key-1');
  assert.equal(hdr(f.calls[1])['idempotency-key'], 'key-1');
  // without an explicit key each call gets its own fresh one
  await uploadVerificationDocument('https://api.test', member, 'other', file, f.impl);
  assert.ok(hdr(f.calls[2])['idempotency-key'].length > 8);
});

test('upload checks type, size and kind before any request is made', async () => {
  const f = fakeFetch(201, {});
  const big = new Blob([new Uint8Array(MAX_DOCUMENT_BYTES + 1)], { type: 'application/pdf' });
  assert.deepEqual(await uploadVerificationDocument('https://api.test', member, 'other', big, f.impl), {
    ok: false,
    reason: 'FILE_TOO_LARGE',
  });
  const gif = new Blob([new Uint8Array(3)], { type: 'image/gif' });
  assert.deepEqual(await uploadVerificationDocument('https://api.test', member, 'other', gif, f.impl), {
    ok: false,
    reason: 'UNSUPPORTED_MEDIA_TYPE',
  });
  const empty = new Blob([], { type: 'application/pdf' });
  assert.deepEqual(await uploadVerificationDocument('https://api.test', member, 'other', empty, f.impl), {
    ok: false,
    reason: 'VALIDATION_FAILED',
  });
  const ok = new Blob([new Uint8Array(3)], { type: 'application/pdf' });
  assert.deepEqual(await uploadVerificationDocument('https://api.test', member, 'bogus' as never, ok, f.impl), {
    ok: false,
    reason: 'VALIDATION_FAILED',
  });
  assert.equal(f.calls.length, 0);
  assert.equal(MAX_DOCUMENT_BYTES, 5 * 1024 * 1024);
});

test('verificationLabel words each status in English and Urdu', () => {
  assert.deepEqual(verificationLabel('pending', 'en'), { tone: 'wait', text: 'Pending' });
  assert.deepEqual(verificationLabel('verified', 'en'), { tone: 'ok', text: 'Verified' });
  assert.deepEqual(verificationLabel('rejected', 'en', 'Blurry photo'), {
    tone: 'bad',
    text: 'Rejected: Blurry photo',
  });
  assert.equal(verificationLabel('rejected', 'en').text, 'Rejected');
  for (const s of ['pending', 'verified', 'rejected'] as const) {
    const ur = verificationLabel(s, 'ur', 'وجہ');
    assert.match(ur.text, /[؀-ۿ]/);
    assert.notEqual(ur.text, verificationLabel(s, 'en', 'وجہ').text);
  }
  assert.match(verificationLabel('rejected', 'ur', 'وجہ').text, /وجہ/);
});

test('only the president sees the verification card', () => {
  assert.equal(canSeeVerification('president'), true);
  for (const role of ['vice_president', 'treasurer', 'committee', 'secretary', '', undefined]) {
    assert.equal(canSeeVerification(role), false);
  }
});

test('I1: an unknown status is never shown as pending', () => {
  assert.equal(resolveVerificationStatus(undefined, undefined), null);
  assert.equal(resolveVerificationStatus(undefined, 'weird'), null);
  assert.equal(resolveVerificationStatus(undefined, 'rejected'), 'rejected');
  assert.equal(resolveVerificationStatus('verified', 'pending'), 'verified');
  assert.equal(resolveVerificationStatus('pending', undefined), 'pending');
  assert.match(checkingStatusText('en'), /Checking/);
  assert.match(checkingStatusText('ur'), /[؀-ۿ]/);
});

test('M5: the public page is on hold until verified, and only known statuses say so', () => {
  assert.equal(publicPageOnHold('pending'), true);
  assert.equal(publicPageOnHold('rejected'), true);
  assert.equal(publicPageOnHold('verified'), false);
  assert.equal(publicPageOnHold(null), false);
});

test('M3/M5: the upload key is stable across retries and rotates on a new file or kind', () => {
  let n = 0;
  const k = new UploadKey(() => `k${++n}`);
  const a = new Blob(['a'], { type: 'image/png' });
  const b = new Blob(['b'], { type: 'image/png' });
  const first = k.keyFor('president_id', a);
  assert.equal(k.keyFor('president_id', a), first);
  const otherKind = k.keyFor('other', a);
  assert.notEqual(otherKind, first);
  assert.equal(k.keyFor('other', a), otherKind);
  assert.notEqual(k.keyFor('other', b), otherKind);
  k.reset();
  assert.notEqual(k.keyFor('other', b), otherKind);
});

test('submit for review needs an uploaded document and nothing in flight or already waiting', () => {
  assert.equal(canSubmitForReview({ documentCount: 0, busy: false, waiting: false }), false);
  assert.equal(canSubmitForReview({ documentCount: 1, busy: false, waiting: false }), true);
  assert.equal(canSubmitForReview({ documentCount: 1, busy: true, waiting: false }), false);
  assert.equal(canSubmitForReview({ documentCount: 2, busy: false, waiting: true }), false);
});
