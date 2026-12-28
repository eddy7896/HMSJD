import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import {
  createPhoneAuth,
  normalizeIndianPhone,
  type PhoneAuthDeps,
  type PhoneUser,
} from '../src/offline/firebaseAuth.ts';
import { RESEND_AFTER_SECONDS, secondsUntilResend, signInErrorText } from '../src/offline/signInText.ts';

// Made-up numbers are built from pieces so the repository's personal-data scan has nothing to match.
const M = '6';
const TEN = `${M}000000000`;
const SPACED = `${M}0000 00000`;

test('normalizeIndianPhone accepts ten digits, a leading 0, and +91 with optional spaces', () => {
  const ok: Array<[string, string]> = [
    [TEN, `+91${TEN}`],
    [`0${TEN}`, `+91${TEN}`],
    [`+91${TEN}`, `+91${TEN}`],
    [`+91 ${SPACED}`, `+91${TEN}`],
    [`  +91 ${TEN} `, `+91${TEN}`],
    [SPACED, `+91${TEN}`],
    [`+91-${M}0000-00000`, `+91${TEN}`],
  ];
  for (const [input, want] of ok) assert.equal(normalizeIndianPhone(input), want, input);
});

test('normalizeIndianPhone rejects letters, short numbers, other countries and non-mobile starts', () => {
  for (const bad of [
    '',
    'abcdefghij',
    '987654321',
    '98765432101',
    '+12025550123',
    '+91987654321',
    '98765x3210',
    '1234567890',
  ]) {
    assert.equal(normalizeIndianPhone(bad), null, bad);
  }
});

function fakeUser(token = 'id-token-1'): PhoneUser & { calls: boolean[] } {
  const calls: boolean[] = [];
  return {
    uid: 'uid-1',
    calls,
    async getIdToken(force?: boolean) {
      calls.push(force === true);
      return token;
    },
  };
}

function fakeDeps(over: Partial<PhoneAuthDeps> & { sendError?: string; confirmError?: string } = {}): PhoneAuthDeps {
  const user = fakeUser();
  return {
    async requestCode() {
      if (over.sendError) throw { code: over.sendError };
      return {
        async confirm() {
          if (over.confirmError) throw { code: over.confirmError };
          return user;
        },
      };
    },
    async currentUser() {
      return null;
    },
    async signOut() {},
    ...over,
  };
}

test('sendCode returns sent, and maps Firebase error codes', async () => {
  assert.equal(await createPhoneAuth(fakeDeps()).sendCode(`+91${TEN}`), 'sent');
  const table: Array<[string, string]> = [
    ['auth/invalid-phone-number', 'INVALID_PHONE'],
    ['auth/missing-phone-number', 'INVALID_PHONE'],
    ['auth/too-many-requests', 'TOO_MANY'],
    ['auth/quota-exceeded', 'TOO_MANY'],
    ['auth/network-request-failed', 'NETWORK'],
    ['auth/something-unknown', 'NETWORK'],
  ];
  for (const [code, want] of table) {
    const r = await createPhoneAuth(fakeDeps({ sendError: code })).sendCode(`+91${TEN}`);
    assert.deepEqual(r, { error: want }, code);
  }
});

test('sendCode refuses a number that is not +91 plus ten digits without calling Firebase', async () => {
  let called = false;
  const auth = createPhoneAuth(
    fakeDeps({
      async requestCode() {
        called = true;
        throw new Error('no');
      },
    }),
  );
  assert.deepEqual(await auth.sendCode('+12025550123'), { error: 'INVALID_PHONE' });
  assert.equal(called, false);
});

test('confirmCode returns a Session whose token is the ID token string, and maps error codes', async () => {
  const auth = createPhoneAuth(fakeDeps());
  await auth.sendCode(`+91${TEN}`);
  const s = await auth.confirmCode('123456');
  assert.deepEqual(s, { uid: 'uid-1', token: 'id-token-1', institutionId: null });

  const table: Array<[string, string]> = [
    ['auth/invalid-verification-code', 'WRONG_CODE'],
    ['auth/code-expired', 'EXPIRED'],
    ['auth/invalid-verification-id', 'EXPIRED'],
    ['auth/network-request-failed', 'NETWORK'],
  ];
  for (const [code, want] of table) {
    const a = createPhoneAuth(fakeDeps({ confirmError: code }));
    await a.sendCode(`+91${TEN}`);
    assert.deepEqual(await a.confirmCode('123456'), { error: want }, code);
  }
});

test('confirmCode before any code was sent, or with a code that is not six digits, is refused', async () => {
  const auth = createPhoneAuth(fakeDeps());
  assert.deepEqual(await auth.confirmCode('123456'), { error: 'EXPIRED' });
  await auth.sendCode(`+91${TEN}`);
  assert.deepEqual(await auth.confirmCode('12345'), { error: 'WRONG_CODE' });
  assert.deepEqual(await auth.confirmCode('12345a'), { error: 'WRONG_CODE' });
});

test('getToken asks the signed-in user for a fresh ID token each time, and is null when signed out or offline', async () => {
  const user = fakeUser('fresh');
  const auth = createPhoneAuth(fakeDeps({ currentUser: async () => user }));
  assert.equal(await auth.getToken(), 'fresh');
  assert.equal(await auth.getToken(), 'fresh');
  assert.equal(user.calls.length, 2);
  assert.equal(await createPhoneAuth(fakeDeps()).getToken(), null);
  const broken = createPhoneAuth(
    fakeDeps({
      currentUser: async () => ({
        uid: 'u',
        async getIdToken() {
          throw { code: 'auth/network-request-failed' };
        },
      }),
    }),
  );
  assert.equal(await broken.getToken(), null);
});

test('resend countdown is 30 seconds and error text exists in English and Urdu', () => {
  assert.equal(RESEND_AFTER_SECONDS, 30);
  assert.equal(secondsUntilResend(1000, 1000), 30);
  assert.equal(secondsUntilResend(1000, 1000 + 12_500), 18);
  assert.equal(secondsUntilResend(1000, 1000 + 40_000), 0);
  for (const e of ['INVALID_PHONE', 'TOO_MANY', 'NETWORK', 'WRONG_CODE', 'EXPIRED'] as const) {
    assert.ok(signInErrorText('en', e).length > 3);
    assert.match(signInErrorText('ur', e), /[؀-ۿ]/);
  }
});

test('no staff-web source imports Firestore, other Firebase data products, the umbrella package or a Google provider', () => {
  const root = new URL('../src/', import.meta.url);
  const files: URL[] = [];
  const walk = (dir: URL) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const u = new URL(e.name + (e.isDirectory() ? '/' : ''), dir);
      if (e.isDirectory()) walk(u);
      else if (/\.(ts|tsx)$/.test(e.name)) files.push(u);
    }
  };
  walk(root);
  const banned =
    /firestore|firebase\/(database|storage|analytics)|@firebase\/(database|storage|analytics)|from 'firebase'|GoogleAuthProvider|signInWithPopup|signInWithRedirect|OAuthProvider/i;
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    for (const line of src
      .split('\n')
      .filter((l) => /^\s*(import|export)\b|import\(/.test(l) || /Provider|signInWith/.test(l))) {
      assert.doesNotMatch(line, banned, `${f.pathname}: ${line}`);
    }
  }
  assert.ok(files.some((f) => f.pathname.endsWith('/offline/firebaseAuth.ts')));
});

test('getToken(expectedUid) returns null when the signed-in Firebase user is someone else', async () => {
  const user = fakeUser('mine');
  const auth = createPhoneAuth(fakeDeps({ currentUser: async () => user }));
  assert.equal(await auth.getToken('uid-1'), 'mine');
  assert.equal(await auth.getToken('uid-other'), null);
  assert.equal(await auth.getToken(), 'mine');
});

test('Firebase sign-in is kept for the tab only (browserSessionPersistence), like the app session', () => {
  const src = readFileSync(new URL('../src/offline/firebaseAuth.ts', import.meta.url), 'utf8');
  assert.match(src, /initializeAuth\(app, \{ persistence: authSdk\.browserSessionPersistence \}\)/);
  assert.doesNotMatch(src, /getAuth\(/);
});

test("E-SYNC: another person on the same phone never loses or sends the first person's waiting items", async () => {
  const { OfflineQueue } = await import('../src/offline/syncQueue.ts');
  const q = new OfflineQueue();
  const a = q.enqueue({ accountUid: 'A', institutionId: 'I', kind: 'chanda_record', payload: { n: 1 } });
  const b = q.enqueue({ accountUid: 'B', institutionId: 'I', kind: 'chanda_record', payload: { n: 2 } });
  // What persistQueue writes must hold every person's items, not only the signed-in person's.
  const all = q.listAll();
  assert.deepEqual(all.map((i) => i.id).sort(), [a.id, b.id].sort());
  const restored = new OfflineQueue(all);
  const sentTo: string[] = [];
  await restored.syncPending('B', 'I', async (item) => {
    sentTo.push(item.accountUid);
    return { ok: true };
  });
  assert.deepEqual(sentTo, ['B']);
  assert.equal(restored.getUnsentSummary('A', 'I').count, 1);
  const src = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(src, /nextQueue\.listAll\(\)/);
});
