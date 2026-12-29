import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createPhoneAuth } from '../src/offline/firebaseAuth.ts';
import { reportMessage } from '../src/offline/report.ts';
import { canShowWork, endSession, sessionIsStale, type Session } from '../src/offline/session.ts';
import { signInErrorText } from '../src/offline/signInText.ts';

const member: Session = { uid: 'u1', token: 't', institutionId: 'i1', role: 'treasurer' };
const noMasjid: Session = { uid: 'u1', token: 't', institutionId: null };

test('C1: with real sign-in the work tabs need a masjid; demo mode keeps the sample account', () => {
  assert.equal(canShowWork(true, null), false);
  assert.equal(canShowWork(true, noMasjid), false);
  assert.equal(canShowWork(true, member), true);
  assert.equal(canShowWork(false, null), true);
  // A dev sign-in with no masjid (the demo's register path) also sees only the register card.
  assert.equal(canShowWork(false, noMasjid), false);
  assert.equal(canShowWork(false, member), true);
});

test('C1: the PIN card and work tabs are gated, and the queue view follows the account', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /canShowWork\(Boolean\(phoneAuth\), session\)/);
  assert.match(app, /showWork && !unlocked/);
  assert.match(
    app,
    /setItems\(queue\.listForAccount\(accountUid, institutionId\)\)[\s\S]{0,120}\[queue, accountUid, institutionId\]/,
  );
  assert.match(app, /const accountUid = phoneAuth \? \(session\?\.uid \?\? ''\)/);
});

test('C2: ending a session signs out, clears the stored session and reloads the page', async () => {
  const log: string[] = [];
  const store = new Map([['k', 'v']]);
  await endSession({
    signOut: async () => void log.push('signOut'),
    removeSession: () => void store.delete('k'),
    reload: () => void log.push('reload'),
  });
  assert.deepEqual(log, ['signOut', 'reload']);
  assert.equal(store.has('k'), false);
  // A failing Firebase sign-out must still clear and reload.
  const log2: string[] = [];
  await endSession({
    signOut: async () => {
      throw new Error('x');
    },
    removeSession: () => void log2.push('remove'),
    reload: () => void log2.push('reload'),
  });
  assert.deepEqual(log2, ['remove', 'reload']);
});

test('C2: sign-out in App uses endSession, not a partial state reset', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /await endSession\(/);
});

test('I1: a failed invite claim keeps its error in the sign-in card (no remount)', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const fn = app.slice(app.indexOf('async function handlePhoneSignedIn'), app.indexOf('// Signing out clears'));
  assert.doesNotMatch(fn, /setSignInKey/);
  assert.match(fn, /return 'NETWORK'/);
  const card = readFileSync(new URL('../src/components/SignIn.tsx', import.meta.url), 'utf8');
  assert.match(card, /if \(failure\) \{[\s\S]{0,200}setStep\('number'\)/);
});

test('I3: INSTITUTION_NOT_VERIFIED is explained in English and Urdu', () => {
  assert.match(reportMessage('INSTITUTION_NOT_VERIFIED'), /on hold until the owner verifies this masjid/);
  assert.match(reportMessage('INSTITUTION_NOT_VERIFIED', 'ur'), /[؀-ۿ]/);
  assert.doesNotMatch(reportMessage('INSTITUTION_NOT_VERIFIED', 'ur'), /INSTITUTION_NOT_VERIFIED/);
});

test('M3: a session is stale only when Firebase has finished and reports no user or another user', () => {
  assert.equal(sessionIsStale('u1', null), true);
  assert.equal(sessionIsStale('u1', 'u2'), true);
  assert.equal(sessionIsStale('u1', 'u1'), false);
  assert.equal(sessionIsStale('u1', undefined), false); // unknown (offline): keep the session
});

test('M3: currentUid is unknown when Firebase cannot load, null when it reports no user', async () => {
  const base = {
    requestCode: async () => ({ confirm: async () => ({ uid: 'u1', getIdToken: async () => 't' }) }),
    signOut: async () => {},
  };
  assert.equal(await createPhoneAuth({ ...base, currentUser: async () => null }).currentUid(), null);
  assert.equal(
    await createPhoneAuth({
      ...base,
      currentUser: async () => ({ uid: 'u1', getIdToken: async () => 't' }),
    }).currentUid(),
    'u1',
  );
  assert.equal(
    await createPhoneAuth({
      ...base,
      currentUser: async () => {
        throw new Error('offline');
      },
    }).currentUid(),
    undefined,
  );
});

test('M5: too many code tries while confirming is its own error, with words', async () => {
  const auth = createPhoneAuth({
    requestCode: async () => ({
      confirm: async () => {
        throw { code: 'auth/too-many-requests' };
      },
    }),
    currentUser: async () => null,
    signOut: async () => {},
  });
  assert.equal(await auth.sendCode(`+91${'6'.padEnd(10, '0')}`), 'sent');
  assert.deepEqual(await auth.confirmCode('123456'), { error: 'TOO_MANY' });
  assert.match(signInErrorText('ur', 'TOO_MANY'), /[؀-ۿ]/);
});

test('M2: a failed Firebase SDK load is not cached', () => {
  const src = readFileSync(new URL('../src/offline/firebaseAuth.ts', import.meta.url), 'utf8');
  assert.match(src, /if \(authPromise === p\) authPromise = null/);
});
