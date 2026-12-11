import assert from 'node:assert/strict';
import test from 'node:test';
import { claimInvites, createDevSession, type Session } from '../src/offline/session.ts';

const IID = '11111111-1111-4111-8111-111111111111';

function fakeFetch(status: number, body: unknown) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

test('P1-1: dev session builds a test token from uid and phone and is refused in production builds', () => {
  const s = createDevSession({ uid: 'u1', phoneE164: '+910000000001', isDev: true });
  assert.equal(s.token, 'test:u1|+910000000001');
  assert.equal(s.uid, 'u1');
  assert.throws(() => createDevSession({ uid: 'u1', phoneE164: '+910000000001', isDev: false }));
});

test('P1-1: claimInvites posts with the token and returns the first membership institution', async () => {
  const f = fakeFetch(200, { memberships: [{ institutionId: IID, role: 'TREASURER' }] });
  const session: Session = { uid: 'u1', token: 'test:u1|+910000000001', institutionId: null };
  const r = await claimInvites('https://api.test', session, f.impl);
  assert.deepEqual(r, { ok: true, institutionId: IID, role: 'TREASURER' });
  assert.equal(f.calls[0].url, 'https://api.test/api/v1/auth/claim-invites');
  assert.equal((f.calls[0].init.headers as Record<string, string>).Authorization, 'Bearer test:u1|+910000000001');
});

test('P1-1: no pending invite and server errors are reported, not guessed', async () => {
  const session: Session = { uid: 'u1', token: 't', institutionId: null };
  assert.deepEqual(await claimInvites('https://api.test', session, fakeFetch(200, { memberships: [] }).impl), {
    ok: false,
    reason: 'NO_INVITE',
  });
  assert.deepEqual(
    await claimInvites('https://api.test', session, fakeFetch(400, { code: 'PHONE_CLAIM_REQUIRED' }).impl),
    { ok: false, reason: 'PHONE_CLAIM_REQUIRED' },
  );
  const net = await claimInvites('https://api.test', session, (async () => {
    throw new TypeError('offline');
  }) as unknown as typeof fetch);
  assert.deepEqual(net, { ok: false, reason: 'NETWORK' });
});
