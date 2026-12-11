import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.ts';
import { InMemoryMemberStore } from '../src/repositories/memberRepository.ts';
import { setupMosqueAndFirstPresident } from '../src/services/memberService.ts';

const ORIGIN = 'http://127.0.0.1:5173';

test('CORS: preflight from an allowed origin succeeds without a token and lists the needed headers', async () => {
  const app = await buildApp({ nodeEnv: 'test', allowTestTokens: true, corsAllowedOrigins: [ORIGIN] });
  try {
    const res = await app.inject({
      method: 'OPTIONS',
      url: '/api/v1/ledger/entries',
      headers: { origin: ORIGIN, 'access-control-request-method': 'POST' },
    });
    assert.equal(res.statusCode, 204);
    assert.equal(res.headers['access-control-allow-origin'], ORIGIN);
    const allowed = String(res.headers['access-control-allow-headers']).toLowerCase();
    for (const h of ['authorization', 'content-type', 'idempotency-key', 'x-institution-id']) {
      assert.ok(allowed.includes(h), h);
    }
    assert.equal(res.headers.vary, 'Origin');
  } finally {
    await app.close();
  }
});

test('CORS: other origins get no allow header, never a wildcard, and auth still applies to real requests', async () => {
  const app = await buildApp({ nodeEnv: 'test', allowTestTokens: true, corsAllowedOrigins: [ORIGIN] });
  try {
    const pre = await app.inject({
      method: 'OPTIONS',
      url: '/api/v1/me',
      headers: { origin: 'https://evil.example', 'access-control-request-method': 'GET' },
    });
    assert.equal(pre.headers['access-control-allow-origin'], undefined);
    const real = await app.inject({ method: 'GET', url: '/api/v1/me', headers: { origin: ORIGIN } });
    assert.equal(real.statusCode, 401);
    assert.equal(real.headers['access-control-allow-origin'], ORIGIN);
  } finally {
    await app.close();
  }
});

test('CORS: production allows no origin unless configured', async () => {
  const app = await buildApp({ nodeEnv: 'production' });
  try {
    const res = await app.inject({
      method: 'OPTIONS',
      url: '/api/v1/me',
      headers: { origin: ORIGIN, 'access-control-request-method': 'GET' },
    });
    assert.equal(res.headers['access-control-allow-origin'], undefined);
  } finally {
    await app.close();
  }
});

test('E-TEN / P1-1: GET /me/memberships returns only the caller’s own active memberships, with no institution header', async () => {
  const store = new InMemoryMemberStore();
  const app = await buildApp({ nodeEnv: 'test', allowTestTokens: true, memberStore: store });
  try {
    const a = await setupMosqueAndFirstPresident(store, {
      institutionName: 'Masjid A',
      presidentPhoneE164: '+911000000001',
      adminActorUid: 'admin',
    });
    await setupMosqueAndFirstPresident(store, {
      institutionName: 'Masjid B',
      presidentPhoneE164: '+911000000002',
      adminActorUid: 'admin',
    });
    for (const [uid, phone] of [
      ['u1', '+911000000001'],
      ['u2', '+911000000002'],
    ]) {
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/claim-invites',
        headers: { authorization: `Bearer test:${uid}|${phone}` },
      });
    }

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/me/memberships',
      headers: { authorization: 'Bearer test:u1' },
    });
    assert.equal(res.statusCode, 200);
    const memberships = res.json().memberships;
    assert.equal(memberships.length, 1);
    assert.equal(memberships[0].institutionId, a.institution.id);
    assert.equal(memberships[0].role, 'president');
    assert.equal(memberships[0].institutionName, 'Masjid A');
    assert.equal('appUserId' in memberships[0], false);

    const none = await app.inject({ method: 'GET', url: '/api/v1/me/memberships' });
    assert.equal(none.statusCode, 401);

    const stranger = await app.inject({
      method: 'GET',
      url: '/api/v1/me/memberships',
      headers: { authorization: 'Bearer test:nobody' },
    });
    assert.deepEqual(stranger.json().memberships, []);
  } finally {
    await app.close();
  }
});

test('E-RBAC: a revoked membership no longer appears in /me/memberships', async () => {
  const store = new InMemoryMemberStore();
  const app = await buildApp({ nodeEnv: 'test', allowTestTokens: true, memberStore: store });
  try {
    await setupMosqueAndFirstPresident(store, {
      institutionName: 'Masjid A',
      presidentPhoneE164: '+911000000001',
      adminActorUid: 'admin',
    });
    const claim = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/claim-invites',
      headers: { authorization: 'Bearer test:u1|+911000000001' },
    });
    const m = claim.json().memberships[0];
    await store.revokeMembership(m.institutionId, m.appUserId);
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/me/memberships',
      headers: { authorization: 'Bearer test:u1' },
    });
    assert.deepEqual(res.json().memberships, []);
  } finally {
    await app.close();
  }
});
