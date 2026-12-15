import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.ts';
import { InMemoryMemberStore } from '../src/repositories/memberRepository.ts';
import { InMemoryReportStore } from '../src/repositories/reportRepository.ts';

const PHONE = '+910000000021';
const auth = (uid: string, phone?: string) => ({
  authorization: `Bearer test:${uid}${phone ? `|${phone}` : ''}`,
});

// The request id is unique per call; everything else must be identical.
const strip = (body: string) => body.replace(/"requestId":"[^"]*"/, '"requestId":"-"');

async function setup() {
  const memberStore = new InMemoryMemberStore();
  const reportStore = new InMemoryReportStore();
  const app = await buildApp({ nodeEnv: 'test', allowTestTokens: true, memberStore, reportStore });
  const reg = await app.inject({
    method: 'POST',
    url: '/api/v1/institutions',
    headers: auth('gate-pres', PHONE),
    payload: { name: 'Masjid Noor', town: 'Pune' },
  });
  assert.equal(reg.statusCode, 201);
  const id: string = reg.json().institution.id;
  const publish = () =>
    app.inject({
      method: 'POST',
      url: '/api/v1/reports/2026-11/publish',
      headers: { ...auth('gate-pres', PHONE), 'x-institution-id': id },
      payload: {},
    });
  const publicGet = (inst: string) => app.inject({ method: 'GET', url: `/api/v1/public/reports/${inst}/2026-11` });
  return { app, memberStore, id, publish, publicGet };
}

test('publish gate: a pending masjid cannot publish; a verified one can', async () => {
  const { app, memberStore, id, publish } = await setup();
  try {
    const blocked = await publish();
    assert.equal(blocked.statusCode, 409);
    assert.equal(blocked.json().code, 'INSTITUTION_NOT_VERIFIED');
    await memberStore.setInstitutionStatus(id, 'verified', null, 'admin');
    assert.equal((await publish()).statusCode, 201);
  } finally {
    await app.close();
  }
});

test('publish gate: a snapshot is hidden when the masjid later becomes rejected', async () => {
  const { app, memberStore, id, publish, publicGet } = await setup();
  try {
    await memberStore.setInstitutionStatus(id, 'verified', null, 'admin');
    assert.equal((await publish()).statusCode, 201);
    assert.equal((await publicGet(id)).statusCode, 200);
    await memberStore.setInstitutionStatus(id, 'rejected', 'bad', 'admin');
    assert.equal((await publicGet(id)).statusCode, 404);
  } finally {
    await app.close();
  }
});

test('publish gate: pending, rejected and unknown masjids give a byte-identical public answer', async () => {
  const { app, memberStore, id, publicGet } = await setup();
  try {
    const unknown = await publicGet('99999999-9999-4999-8999-999999999999');
    const junk = await publicGet('not-a-uuid');
    const pending = await publicGet(id);
    await memberStore.setInstitutionStatus(id, 'rejected', 'no', 'admin');
    const rejected = await publicGet(id);
    for (const r of [junk, pending, rejected]) {
      assert.equal(r.statusCode, 404);
      assert.equal(strip(r.body), strip(unknown.body));
    }
  } finally {
    await app.close();
  }
});

test('publish gate: /me/memberships shows the masjid status', async () => {
  const { app, memberStore, id } = await setup();
  try {
    const get = async () =>
      (await app.inject({ method: 'GET', url: '/api/v1/me/memberships', headers: auth('gate-pres', PHONE) })).json();
    assert.equal((await get()).memberships[0].institutionStatus, 'pending');
    await memberStore.setInstitutionStatus(id, 'verified', null, 'admin');
    assert.equal((await get()).memberships[0].institutionStatus, 'verified');
  } finally {
    await app.close();
  }
});
