import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import Fastify from 'fastify';
import type { VerifiedIdentity } from '../src/auth/verifyToken.ts';
import { buildApp } from '../src/app.ts';
import { runVerifyCli } from '../src/cli/verify.ts';
import { isMainModule } from '../src/cli/isMain.ts';
import { registerAuthGuard } from '../src/plugins/authGuard.ts';
import { assertPlatformOwnerConfig, parsePlatformOwnerPhones } from '../src/plugins/platformOwner.ts';
import { InMemoryMemberStore } from '../src/repositories/memberRepository.ts';
import { InMemoryPhase2Store } from '../src/repositories/phase2Repository.ts';
import { InMemoryReportStore } from '../src/repositories/reportRepository.ts';
import { InMemoryVerificationStore } from '../src/repositories/verificationRepository.ts';
import { InMemoryBlobStore } from '../src/storage/blobStore.ts';

// Made-up numbers only.
const OWNER_PHONE = '+910000000099';
const OWNER = ['pv-owner', OWNER_PHONE] as const;
const PRES_A = ['pv-pres-a', '+910000000041'] as const;
const PRES_B = ['pv-pres-b', '+910000000042'] as const;
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100, 7)]);

// Test tokens can never be on while owner phones are set, so these tests use a stand-in verifier
// (the place Firebase verification plugs in): `fake:<uid>|<phone>`.
const fakeVerifier = async (token: string): Promise<VerifiedIdentity> => {
  if (!token.startsWith('fake:')) throw new Error('bad token');
  const [uid, phone] = token.slice(5).split('|');
  return phone ? { uid, phoneNumber: phone } : { uid };
};
const auth = (uid: string, phone?: string, inst?: string) => ({
  authorization: `Bearer fake:${uid}${phone ? `|${phone}` : ''}`,
  ...(inst ? { 'x-institution-id': inst } : {}),
});

/** `null` leaves the option out of buildApp entirely. */
async function setup(platformOwnerPhones: string[] | null = [OWNER_PHONE]) {
  const memberStore = new InMemoryMemberStore();
  const phase2Store = new InMemoryPhase2Store();
  const reportStore = new InMemoryReportStore();
  const verificationStore = new InMemoryVerificationStore();
  const blobStore = new InMemoryBlobStore();
  const app = await buildApp({
    nodeEnv: 'test',
    allowTestTokens: false,
    tokenVerifier: fakeVerifier,
    memberStore,
    phase2Store,
    reportStore,
    verificationStore,
    blobStore,
    ...(platformOwnerPhones ? { platformOwnerPhones } : {}),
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
  const idA = await register(...PRES_A, 'Masjid Noor');
  const idB = await register(...PRES_B, 'Masjid Rahma');
  const upload = async (who: readonly [string, string], inst: string) => {
    const r = await app.inject({
      method: 'POST',
      url: '/api/v1/verification/documents?kind=registration_certificate',
      headers: { ...auth(...who, inst), 'content-type': 'image/jpeg', 'idempotency-key': randomUUID() },
      payload: JPEG,
    });
    assert.ok(r.statusCode === 201, r.body);
    return r.json().document.id as string;
  };
  const submit = async (who: readonly [string, string], inst: string) => {
    const r = await app.inject({ method: 'POST', url: '/api/v1/verification/submit', headers: auth(...who, inst) });
    assert.equal(r.statusCode, 200, r.body);
  };
  const queue = (who: readonly [string, string] = OWNER, inst?: string) =>
    app.inject({ method: 'GET', url: '/api/v1/platform/verifications?status=pending', headers: auth(...who, inst) });
  const decide = (id: string, payload: unknown, who: readonly [string, string] = OWNER, inst?: string) =>
    app.inject({
      method: 'POST',
      url: `/api/v1/platform/institutions/${id}/decision`,
      headers: auth(...who, inst),
      payload: payload as Record<string, unknown>,
    });
  const doc = (id: string, who: readonly [string, string] = OWNER, inst?: string) =>
    app.inject({ method: 'GET', url: `/api/v1/platform/documents/${id}`, headers: auth(...who, inst) });
  return {
    app,
    memberStore,
    phase2Store,
    verificationStore,
    blobStore,
    idA,
    idB,
    upload,
    submit,
    queue,
    decide,
    doc,
  };
}

test('platform: a masjid member of any role gets 403 on every platform route, even with their own masjid header', async () => {
  const s = await setup();
  try {
    const docId = await s.upload(PRES_A, s.idA);
    await s.submit(PRES_A, s.idA);
    // Members of masjid A in every staff role.
    const members: Array<readonly [string, string]> = [PRES_A];
    for (const [i, role] of (['vice_president', 'treasurer', 'committee'] as const).entries()) {
      const who = [`pv-${role}`, `+91000000005${i}`] as const;
      const user = await s.memberStore.upsertUser(...who);
      await s.memberStore.upsertMembership({
        institutionId: s.idA,
        appUserId: user.id,
        role,
        canApproveVouchers: role !== 'committee',
      });
      members.push(who);
    }
    for (const who of members) {
      for (const inst of [s.idA, undefined]) {
        const responses = [
          await s.queue(who, inst),
          await s.doc(docId, who, inst),
          await s.decide(s.idA, { decision: 'verified' }, who, inst),
          await s.decide(s.idA, { decision: 'rejected', reason: 'x' }, who, inst),
        ];
        for (const r of responses) {
          assert.equal(r.statusCode, 403, `${who[0]} ${inst ?? 'no header'}: ${r.body}`);
          assert.ok(!r.body.includes('Masjid Noor'));
        }
      }
    }
    assert.equal((await s.memberStore.findInstitution(s.idA))?.status, 'pending', 'nobody changed the status');
    // No token at all: 401. A token without a phone, or the owner's uid without the owner's phone: 403.
    assert.equal(
      (await s.app.inject({ method: 'GET', url: '/api/v1/platform/verifications?status=pending' })).statusCode,
      401,
    );
    assert.equal((await s.queue(['pv-owner', ''] as unknown as readonly [string, string])).statusCode, 403);
    assert.equal((await s.queue(['pv-owner', '+910000000098'])).statusCode, 403);
  } finally {
    await s.app.close();
  }
});

test('platform: an empty or missing owner list denies everyone, the owner phone included', async () => {
  for (const phones of [[], null, ['   ', '']]) {
    const s = await setup(phones);
    try {
      await s.upload(PRES_A, s.idA);
      await s.submit(PRES_A, s.idA);
      assert.equal((await s.queue()).statusCode, 403);
      assert.equal((await s.decide(s.idA, { decision: 'verified' })).statusCode, 403);
      assert.equal((await s.doc('0'.repeat(32))).statusCode, 403);
      assert.equal((await s.memberStore.findInstitution(s.idA))?.status, 'pending');
    } finally {
      await s.app.close();
    }
  }
});

test('platform: PLATFORM_OWNER_PHONES is split on commas, trimmed, blanks dropped; unset means nobody', () => {
  assert.deepEqual(parsePlatformOwnerPhones(undefined), []);
  assert.deepEqual(parsePlatformOwnerPhones(''), []);
  assert.deepEqual(parsePlatformOwnerPhones(' , ,'), []);
  assert.deepEqual(parsePlatformOwnerPhones(' +910000000099 ,, +910000000098'), ['+910000000099', '+910000000098']);
});

test('platform: the owner lists submitted masjids with names and document facts only, and reads a document', async () => {
  const s = await setup();
  try {
    const docId = await s.upload(PRES_A, s.idA);
    await s.upload(PRES_B, s.idB); // B uploads but never submits: not in the queue.
    await s.submit(PRES_A, s.idA);
    const q = await s.queue();
    assert.equal(q.statusCode, 200, q.body);
    const items = q.json().items;
    assert.equal(items.length, 1);
    assert.equal(items[0].id, s.idA);
    assert.equal(items[0].name, 'Masjid Noor');
    assert.equal(items[0].town, 'Pune');
    assert.equal(items[0].status, 'pending');
    assert.ok(typeof items[0].submittedAt === 'string');
    assert.equal(items[0].documents.length, 1);
    assert.deepEqual(Object.keys(items[0].documents[0]).sort(), ['byteSize', 'contentType', 'createdAt', 'id', 'kind']);
    assert.equal(items[0].documents[0].id, docId);
    assert.ok(!/blob|\+91/i.test(q.body), 'no storage keys or phone numbers in the queue');

    const bad = await s.app.inject({
      method: 'GET',
      url: '/api/v1/platform/verifications?status=everything',
      headers: auth(...OWNER),
    });
    assert.equal(bad.statusCode, 400);

    const bytes = await s.doc(docId);
    assert.equal(bytes.statusCode, 200);
    assert.deepEqual(bytes.rawPayload, JPEG);
    assert.equal(bytes.headers['content-type'], 'image/jpeg');
    assert.equal(bytes.headers['x-content-type-options'], 'nosniff');
    assert.equal(bytes.headers['cache-control'], 'private, no-store');
    assert.equal(bytes.headers['content-disposition'], 'attachment');
    assert.equal((await s.doc('f'.repeat(32))).statusCode, 404);
    assert.equal((await s.doc('not-a-document')).statusCode, 404);
  } finally {
    await s.app.close();
  }
});

test('platform: approving lets the president publish; the decision is audited as the owner', async () => {
  const s = await setup();
  try {
    await s.upload(PRES_A, s.idA);
    await s.submit(PRES_A, s.idA);
    const publish = () =>
      s.app.inject({
        method: 'POST',
        url: '/api/v1/reports/2026-11/publish',
        headers: auth(...PRES_A, s.idA),
        payload: {},
      });
    assert.equal((await publish()).statusCode, 409);
    const ok = await s.decide(s.idA, { decision: 'verified' });
    assert.equal(ok.statusCode, 200, ok.body);
    assert.equal(ok.json().status, 'verified');
    assert.equal((await publish()).statusCode, 201);
    assert.equal((await s.queue()).json().items.length, 0);
    const owner = s.memberStore.usersByUid.get('pv-owner');
    assert.ok(owner, 'the owner has an app user row for the audit');
    const audit = s.memberStore.audits.filter((a) => a.action === 'institution.verify');
    assert.equal(audit.length, 1);
    assert.equal(audit[0].actorUserId, owner.id);
    assert.equal(audit[0].institutionId, s.idA);
    // Deciding again with nothing new submitted is refused.
    const again = await s.decide(s.idA, { decision: 'rejected', reason: 'late' });
    assert.equal(again.statusCode, 409);
    assert.equal(again.json().code, 'NOT_SUBMITTED');
  } finally {
    await s.app.close();
  }
});

test('platform: reject needs a reason; the president sees it; a resubmission puts the masjid back in the queue', async () => {
  const s = await setup();
  try {
    await s.upload(PRES_A, s.idA);
    await s.upload(PRES_B, s.idB);
    await s.submit(PRES_A, s.idA);
    await s.submit(PRES_B, s.idB);
    for (const payload of [{ decision: 'rejected' }, { decision: 'rejected', reason: '   ' }]) {
      const r = await s.decide(s.idA, payload);
      assert.equal(r.statusCode, 400);
      assert.equal(r.json().code, 'REASON_REQUIRED');
    }
    for (const payload of [{ decision: 'maybe' }, {}, { decision: 'verified', reason: 5 }]) {
      assert.equal((await s.decide(s.idA, payload)).statusCode, 400);
    }
    const rej = await s.decide(s.idA, { decision: 'rejected', reason: 'Certificate unreadable' });
    assert.equal(rej.statusCode, 200, rej.body);
    const mine = (
      await s.app.inject({ method: 'GET', url: '/api/v1/verification', headers: auth(...PRES_A, s.idA) })
    ).json();
    assert.equal(mine.status, 'rejected');
    assert.equal(mine.statusReason, 'Certificate unreadable');
    const other = await s.app.inject({ method: 'GET', url: '/api/v1/verification', headers: auth(...PRES_B, s.idB) });
    assert.equal(other.json().statusReason, null);
    assert.ok(!other.body.includes('Certificate unreadable'));
    const audit = s.memberStore.audits.filter((a) => a.action === 'institution.reject');
    assert.equal(audit.length, 1);
    assert.deepEqual(audit[0].metadata, { reason: 'Certificate unreadable' });

    let ids = (await s.queue()).json().items.map((i: { id: string }) => i.id);
    assert.deepEqual(ids, [s.idB], 'a decided masjid leaves the queue');
    await s.upload(PRES_A, s.idA);
    await s.submit(PRES_A, s.idA);
    ids = (await s.queue()).json().items.map((i: { id: string }) => i.id);
    assert.deepEqual(ids.sort(), [s.idA, s.idB].sort(), 'a resubmitted masjid is back in the queue');
    const item = (await s.queue()).json().items.find((i: { id: string }) => i.id === s.idA);
    assert.equal(item.status, 'rejected');
    assert.equal(item.statusReason, 'Certificate unreadable');
    assert.equal(item.documents.length, 2);
    assert.equal((await s.decide(s.idA, { decision: 'verified' })).statusCode, 200);
    assert.equal((await s.memberStore.findInstitution(s.idA))?.statusReason, null);
  } finally {
    await s.app.close();
  }
});

test('platform: a decision without a submission is 409 NOT_SUBMITTED; an unknown masjid is 404', async () => {
  const s = await setup();
  try {
    await s.upload(PRES_A, s.idA); // uploaded but not submitted
    const r = await s.decide(s.idA, { decision: 'verified' });
    assert.equal(r.statusCode, 409);
    assert.equal(r.json().code, 'NOT_SUBMITTED');
    assert.equal((await s.decide(randomUUID(), { decision: 'verified' })).statusCode, 404);
    assert.equal((await s.decide('not-a-uuid', { decision: 'verified' })).statusCode, 404);
    assert.equal((await s.memberStore.findInstitution(s.idA))?.status, 'pending');
    assert.equal(s.memberStore.audits.filter((a) => a.action.startsWith('institution.v')).length, 0);
  } finally {
    await s.app.close();
  }
});

test('platform CLI: list, show, approve and reject call the stores directly and audit as the CLI owner actor', async () => {
  const s = await setup();
  try {
    await s.upload(PRES_A, s.idA);
    await s.upload(PRES_B, s.idB);
    await s.submit(PRES_A, s.idA);
    await s.submit(PRES_B, s.idB);
    const out: string[] = [];
    const deps = {
      memberStore: s.memberStore,
      verificationStore: s.verificationStore,
      print: (line: string) => out.push(line),
    };
    await runVerifyCli(['list'], deps);
    const listed = JSON.parse(out.pop() ?? '[]');
    assert.equal(listed.length, 2);
    await runVerifyCli(['show', s.idA], deps);
    const shown = JSON.parse(out.pop() ?? '{}');
    assert.equal(shown.id, s.idA);
    assert.equal(shown.documents.length, 1);
    await assert.rejects(runVerifyCli(['reject', s.idB], deps), /reason/i);
    await assert.rejects(runVerifyCli(['approve'], deps), /Usage/);
    await assert.rejects(runVerifyCli(['dance'], deps), /Usage/);
    await runVerifyCli(['approve', s.idA], deps);
    await runVerifyCli(['reject', s.idB, 'Name does not match'], deps);
    assert.equal((await s.memberStore.findInstitution(s.idA))?.status, 'verified');
    const b = await s.memberStore.findInstitution(s.idB);
    assert.equal(b?.status, 'rejected');
    assert.equal(b?.statusReason, 'Name does not match');
    const cliActor = s.memberStore.usersByUid.get('platform-owner-cli');
    assert.ok(cliActor);
    const decisions = s.memberStore.audits.filter(
      (a) => a.action.startsWith('institution.') && a.action !== 'institution.register',
    );
    assert.equal(decisions.length, 2);
    assert.ok(decisions.every((a) => a.actorUserId === cliActor.id));
    await assert.rejects(runVerifyCli(['approve', s.idA], deps), /NOT_SUBMITTED|submitted/i);
  } finally {
    await s.app.close();
  }
});

test('startup: owner phones together with test tokens are refused, and the error never prints a number', async () => {
  for (const env of ['test', 'development']) {
    await assert.rejects(
      buildApp({ nodeEnv: env, allowTestTokens: true, platformOwnerPhones: [OWNER_PHONE] }),
      (error: Error) => /ALLOW_TEST_TOKENS/.test(error.message) && !error.message.includes(OWNER_PHONE),
    );
  }
  assert.throws(
    () => assertPlatformOwnerConfig([OWNER_PHONE], true),
    (error: Error) => /PLATFORM_OWNER_PHONES/.test(error.message) && !error.message.includes(OWNER_PHONE),
  );
  // Test tokens without owners, or owners without test tokens, start normally.
  await (await buildApp({ nodeEnv: 'test', allowTestTokens: true })).close();
  await (await buildApp({ nodeEnv: 'test', allowTestTokens: false, platformOwnerPhones: [OWNER_PHONE] })).close();
});

test('startup: every owner entry must be strict E.164; the error names the position, never the number', async () => {
  for (const bad of ['910000000099', '+91 0000000099', '+0123456789', '+12', 'owner', '+910000000099x']) {
    assert.throws(
      () => parsePlatformOwnerPhones(`+910000000098,${bad}`),
      (error: Error) => /entry 2/.test(error.message) && !error.message.includes(bad),
      bad,
    );
    await assert.rejects(
      buildApp({ nodeEnv: 'test', allowTestTokens: false, platformOwnerPhones: [bad] }),
      (error: Error) => /entry 1/.test(error.message) && !error.message.includes(bad),
    );
  }
  // Blanks are dropped before the check, so their position still counts in the message.
  assert.throws(() => parsePlatformOwnerPhones(' , bad'), /entry 2/);
});

test('guard: a route flagged platformOwner but missing from the allow-list fails closed (403) for owner and member', async () => {
  const app = Fastify();
  registerAuthGuard(app, {
    nodeEnv: 'test',
    verifier: fakeVerifier,
    lookupMembership: async () => null,
    platformOwnerPhones: [OWNER_PHONE],
  });
  app.get('/api/v1/platform/not-listed', { config: { platformOwner: true } }, async () => ({ leaked: true }));
  try {
    for (const who of [OWNER, PRES_A]) {
      const r = await app.inject({ method: 'GET', url: '/api/v1/platform/not-listed', headers: auth(...who) });
      assert.equal(r.statusCode, 403, `${who[0]}: ${r.body}`);
      assert.ok(!r.body.includes('leaked'));
    }
  } finally {
    await app.close();
  }
});

test('guard: an allow-listed platform path whose route lacks the platformOwner flag fails closed (403) for owner and member', async () => {
  const app = Fastify();
  registerAuthGuard(app, {
    nodeEnv: 'test',
    verifier: fakeVerifier,
    lookupMembership: async () => null,
    platformOwnerPhones: [OWNER_PHONE],
  });
  app.get('/api/v1/platform/verifications', async () => ({ leaked: true }));
  try {
    for (const who of [OWNER, PRES_A]) {
      const r = await app.inject({ method: 'GET', url: '/api/v1/platform/verifications', headers: auth(...who) });
      assert.equal(r.statusCode, 403, `${who[0]}: ${r.body}`);
      assert.ok(!r.body.includes('leaked'));
    }
  } finally {
    await app.close();
  }
});

test('CLI entry check: matches the running file through a path with a space and a symlink', () => {
  const real = new URL('../src/cli/verify.ts', import.meta.url);
  const dir = mkdtempSync(join(tmpdir(), 'hmsjd cli '));
  try {
    const link = join(dir, 'verify link.ts');
    symlinkSync(real, link);
    assert.equal(isMainModule(real.href, link), true);
    assert.equal(isMainModule(pathToFileURL(join(dir, 'other.ts')).href, link), false);
    assert.equal(isMainModule(real.href, undefined), false);
    // The CLI main really runs when started through that path: it stops on the missing DATABASE_URL.
    const env = { ...process.env };
    delete env.DATABASE_URL;
    const run = spawnSync(process.execPath, ['--experimental-strip-types', link, 'list'], { env, encoding: 'utf8' });
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, /DATABASE_URL is required/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
