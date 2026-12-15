import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFirebaseVerifier, resolveFirebaseConfig } from '../src/auth/firebaseVerifier.ts';
import { verifyBearerHeader } from '../src/auth/verifyToken.ts';

function fakeAuth(result: { uid: string; phone_number?: string } | Error) {
  const calls: Array<{ token: string; checkRevoked?: boolean }> = [];
  return {
    calls,
    auth: {
      async verifyIdToken(token: string, checkRevoked?: boolean) {
        calls.push({ token, checkRevoked });
        if (result instanceof Error) throw result;
        return result;
      },
    },
  };
}

test('a valid token maps uid and phone number', async () => {
  const { auth } = fakeAuth({ uid: 'u1', phone_number: '+15550000001' });
  const verify = createFirebaseVerifier({ auth });
  assert.deepEqual(await verify('tok'), { uid: 'u1', phoneNumber: '+15550000001' });
});

test('a token without a phone number gives an identity without phoneNumber', async () => {
  const { auth } = fakeAuth({ uid: 'u2' });
  const verify = createFirebaseVerifier({ auth });
  const identity = await verify('tok');
  assert.deepEqual(identity, { uid: 'u2' });
  assert.equal('phoneNumber' in identity, false);
});

test('revocation is always checked', async () => {
  const { auth, calls } = fakeAuth({ uid: 'u1' });
  await createFirebaseVerifier({ auth })('tok');
  assert.deepEqual(calls, [{ token: 'tok', checkRevoked: true }]);
});

test('a verifier error makes the bearer header answer null (401)', async () => {
  const { auth } = fakeAuth(new Error('revoked'));
  const verifier = createFirebaseVerifier({ auth });
  const identity = await verifyBearerHeader('Bearer abc', { nodeEnv: 'production', verifier });
  assert.equal(identity, null);
});

test('production without FIREBASE_PROJECT_ID is refused', () => {
  assert.throws(() => resolveFirebaseConfig({ NODE_ENV: 'production' }), /FIREBASE_PROJECT_ID/);
  assert.throws(
    () => resolveFirebaseConfig({ NODE_ENV: 'production', FIREBASE_PROJECT_ID: ' ' }),
    /FIREBASE_PROJECT_ID/,
  );
});

test('production with a project id is enabled', () => {
  const config = resolveFirebaseConfig({ NODE_ENV: 'production', FIREBASE_PROJECT_ID: 'p', ALLOW_TEST_TOKENS: 'true' });
  assert.deepEqual(config, { enabled: true, projectId: 'p', emulatorHost: undefined });
});

test('development without a project id leaves the real verifier off', () => {
  assert.deepEqual(resolveFirebaseConfig({ NODE_ENV: 'development' }), { enabled: false });
});

test('the emulator host is passed through when set', () => {
  const config = resolveFirebaseConfig({ FIREBASE_PROJECT_ID: 'p', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099' });
  assert.deepEqual(config, { enabled: true, projectId: 'p', emulatorHost: '127.0.0.1:9099' });
});

test('the emulator host is refused in production', () => {
  assert.throws(
    () =>
      resolveFirebaseConfig({ NODE_ENV: 'production', FIREBASE_PROJECT_ID: 'p', FIREBASE_AUTH_EMULATOR_HOST: 'x:1' }),
    /FIREBASE_AUTH_EMULATOR_HOST/,
  );
});

test('a whitespace-only emulator host is still refused in production', () => {
  assert.throws(
    () =>
      resolveFirebaseConfig({ NODE_ENV: 'production', FIREBASE_PROJECT_ID: 'p', FIREBASE_AUTH_EMULATOR_HOST: '  ' }),
    /FIREBASE_AUTH_EMULATOR_HOST/,
  );
  // An empty string is the same as unset.
  assert.equal(
    resolveFirebaseConfig({ NODE_ENV: 'production', FIREBASE_PROJECT_ID: 'p', FIREBASE_AUTH_EMULATOR_HOST: '' })
      .enabled,
    true,
  );
});

test('a test token is refused in production even with a verifier present', async () => {
  const { auth, calls } = fakeAuth({ uid: 'u1' });
  const verifier = createFirebaseVerifier({ auth });
  const identity = await verifyBearerHeader('Bearer test:u1|+15550000001', {
    nodeEnv: 'production',
    allowTestTokens: true,
    verifier,
  });
  assert.equal(identity, null);
  assert.equal(calls.length, 0);
});

test('a failed SDK load fails closed and is retried on the next request', async () => {
  let loads = 0;
  const { auth } = fakeAuth({ uid: 'u1' });
  const verify = createFirebaseVerifier({
    projectId: 'p',
    loadAuth: async () => {
      loads += 1;
      if (loads === 1) throw new Error('load failed');
      return auth;
    },
  });
  await assert.rejects(() => verify('tok'), /load failed/);
  assert.deepEqual(await verify('tok'), { uid: 'u1' });
  assert.equal(loads, 2);
});
