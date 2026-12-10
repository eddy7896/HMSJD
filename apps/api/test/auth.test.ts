import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.ts';

const MOSQUE_A = '11111111-1111-4111-8111-111111111111';
const MOSQUE_B = '22222222-2222-4222-8222-222222222222';

test('E-AUTH: protected route rejects unauthenticated requests with ErrorEnvelope', async () => {
  const app = await buildApp({ nodeEnv: 'test', allowTestTokens: true });
  try {
    const res = await app.inject({ method: 'GET', url: '/api/v1/me' });
    assert.equal(res.statusCode, 401);
    const body = res.json();
    assert.equal(body.code, 'AUTH_REQUIRED');
    assert.ok(typeof body.requestId === 'string' && body.requestId.length > 0);
  } finally {
    await app.close();
  }
});

test('E-AUTH: test tokens are always rejected in production mode', async () => {
  const app = await buildApp({
    nodeEnv: 'production',
    allowTestTokens: true,
    lookupMembership: async (uid, institutionId) => ({
      institutionId,
      appUserId: uid,
      role: 'treasurer',
      canApproveVouchers: false,
      active: true,
    }),
  });
  try {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: {
        authorization: 'Bearer test:user-1',
        'x-institution-id': MOSQUE_A,
      },
    });
    assert.equal(res.statusCode, 401);
    assert.equal(res.json().code, 'AUTH_REQUIRED');
  } finally {
    await app.close();
  }
});

test('E-TEN / E-RBAC: user of mosque A is allowed on mosque A and denied on mosque B', async () => {
  const app = await buildApp({
    nodeEnv: 'test',
    allowTestTokens: true,
    lookupMembership: async (uid, institutionId) => {
      if (uid === 'user-a' && institutionId === MOSQUE_A) {
        return {
          institutionId: MOSQUE_A,
          appUserId: 'app-user-a',
          role: 'treasurer',
          canApproveVouchers: false,
          active: true,
        };
      }
      return null;
    },
  });

  try {
    const ok = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: {
        authorization: 'Bearer test:user-a',
        'x-institution-id': MOSQUE_A,
      },
    });
    assert.equal(ok.statusCode, 200);
    assert.deepEqual(ok.json(), { institutionId: MOSQUE_A, role: 'treasurer' });

    const crossMosque = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: {
        authorization: 'Bearer test:user-a',
        'x-institution-id': MOSQUE_B,
      },
    });
    assert.equal(crossMosque.statusCode, 403);
    assert.equal(crossMosque.json().code, 'FORBIDDEN');
  } finally {
    await app.close();
  }
});

test('E-RBAC: unlisted route without explicit policy is denied by default', async () => {
  const app = await buildApp({
    nodeEnv: 'test',
    allowTestTokens: true,
    lookupMembership: async () => ({
      institutionId: MOSQUE_A,
      appUserId: 'app-user-a',
      role: 'president',
      canApproveVouchers: true,
      active: true,
    }),
  });
  app.get('/api/v1/undeclared', async () => ({ secret: true }));

  try {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/undeclared',
      headers: {
        authorization: 'Bearer test:user-a',
        'x-institution-id': MOSQUE_A,
      },
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json().code, 'FORBIDDEN');
  } finally {
    await app.close();
  }
});
