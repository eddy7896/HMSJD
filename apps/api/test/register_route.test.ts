import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.ts';
import { InMemoryMemberStore } from '../src/repositories/memberRepository.ts';
import { setupMosqueAndFirstPresident } from '../src/services/memberService.ts';

const PHONE = '+910000000011';
const auth = (uid: string, phone?: string) => ({
  authorization: `Bearer test:${uid}${phone ? `|${phone}` : ''}`,
});

async function setup() {
  const store = new InMemoryMemberStore();
  const app = await buildApp({ nodeEnv: 'test', allowTestTokens: true, memberStore: store });
  return { store, app };
}

test('register: a phone-bearing token creates a pending masjid and a president', async () => {
  const { app } = await setup();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/institutions',
      headers: auth('reg1', PHONE),
      payload: { name: '  Masjid Noor  ', town: ' Pune ' },
    });
    assert.equal(res.statusCode, 201);
    const body = res.json();
    assert.equal(body.institution.name, 'Masjid Noor');
    assert.equal(body.institution.status, 'pending');
    assert.equal(body.membership.role, 'president');
  } finally {
    await app.close();
  }
});

test('register: token without a phone gets 400 PHONE_CLAIM_REQUIRED', async () => {
  const { app } = await setup();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/institutions',
      headers: auth('reg2'),
      payload: { name: 'Masjid Noor', town: 'Pune' },
    });
    assert.equal(res.statusCode, 400);
    assert.equal(res.json().code, 'PHONE_CLAIM_REQUIRED');
  } finally {
    await app.close();
  }
});

test('register: a second call by the same person is 409 ALREADY_MEMBER', async () => {
  const { app } = await setup();
  try {
    const call = () =>
      app.inject({
        method: 'POST',
        url: '/api/v1/institutions',
        headers: auth('reg3', PHONE),
        payload: { name: 'Masjid Noor', town: 'Pune' },
      });
    assert.equal((await call()).statusCode, 201);
    const second = await call();
    assert.equal(second.statusCode, 409);
    assert.equal(second.json().code, 'ALREADY_MEMBER');
  } finally {
    await app.close();
  }
});

test('register: a phone with a pending invite gets 409 INVITE_PENDING', async () => {
  const { store, app } = await setup();
  try {
    await setupMosqueAndFirstPresident(store, {
      institutionName: 'Masjid A',
      presidentPhoneE164: PHONE,
      adminActorUid: 'admin',
    });
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/institutions',
      headers: auth('reg4', PHONE),
      payload: { name: 'Masjid Noor', town: 'Pune' },
    });
    assert.equal(res.statusCode, 409);
    assert.equal(res.json().code, 'INVITE_PENDING');
  } finally {
    await app.close();
  }
});

test('register: bad name or town is 400, no token is 401', async () => {
  const { app } = await setup();
  try {
    const blank = await app.inject({
      method: 'POST',
      url: '/api/v1/institutions',
      headers: auth('reg5', PHONE),
      payload: { name: '   ', town: 'Pune' },
    });
    assert.equal(blank.statusCode, 400);
    assert.equal(blank.json().code, 'INVALID_NAME');
    const town = await app.inject({
      method: 'POST',
      url: '/api/v1/institutions',
      headers: auth('reg5', PHONE),
      payload: { name: 'Masjid Noor', town: 'P' },
    });
    assert.equal(town.statusCode, 400);
    assert.equal(town.json().code, 'INVALID_TOWN');
    const none = await app.inject({
      method: 'POST',
      url: '/api/v1/institutions',
      payload: { name: 'Masjid Noor', town: 'Pune' },
    });
    assert.equal(none.statusCode, 401);
  } finally {
    await app.close();
  }
});

test('E-TEN: the new president manages their own masjid and is refused on another', async () => {
  const { store, app } = await setup();
  try {
    const other = await setupMosqueAndFirstPresident(store, {
      institutionName: 'Masjid Other',
      presidentPhoneE164: '+910000000012',
      adminActorUid: 'admin',
    });
    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/institutions',
      headers: auth('reg6', PHONE),
      payload: { name: 'Masjid Noor', town: 'Pune' },
    });
    const mine = reg.json().institution.id;
    const own = await app.inject({
      method: 'GET',
      url: '/api/v1/members',
      headers: { ...auth('reg6', PHONE), 'x-institution-id': mine },
    });
    assert.equal(own.statusCode, 200);
    const foreign = await app.inject({
      method: 'GET',
      url: '/api/v1/members',
      headers: { ...auth('reg6', PHONE), 'x-institution-id': other.institution.id },
    });
    assert.equal(foreign.statusCode, 403);
  } finally {
    await app.close();
  }
});

test('register: control characters, missing body and over-length town are 400', async () => {
  const { app } = await setup();
  try {
    const post = (payload: unknown) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/institutions',
        headers: auth('reg7', PHONE),
        payload: payload as never,
      });
    const cases: Array<[unknown, string]> = [
      [{ name: 'Masjid\nNoor', town: 'Pune' }, 'INVALID_NAME'],
      [{ name: 'Masjid\u0000Noor', town: 'Pune' }, 'INVALID_NAME'],
      [{ name: 'Masjid Noor', town: 'Pu\tne' }, 'INVALID_TOWN'],
      [{ name: 'Masjid Noor', town: 'x'.repeat(61) }, 'INVALID_TOWN'],
      [undefined, 'INVALID_NAME'],
      [[], 'INVALID_NAME'],
    ];
    for (const [payload, code] of cases) {
      const res = await post(payload);
      assert.equal(res.statusCode, 400, code);
      assert.equal(res.json().code, code);
    }
  } finally {
    await app.close();
  }
});
