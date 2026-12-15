import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.ts';
import { InMemoryMemberStore } from '../src/repositories/memberRepository.ts';
import { claimInvitesOnSignIn, setupMosqueAndFirstPresident } from '../src/services/memberService.ts';

const PRES = '+910000000031';
const PRES_B = '+910000000032';
const TREAS = '+910000000033';
const INVITEE = '+910000000034';
const INVITEE2 = '+910000000035';
const INVITEE3 = '+910000000036';
const INVITEE4 = '+910000000037';

async function setup() {
  const store = new InMemoryMemberStore();
  const app = await buildApp({ nodeEnv: 'test', allowTestTokens: true, memberStore: store });
  const a = await setupMosqueAndFirstPresident(store, {
    institutionName: 'Masjid A',
    presidentPhoneE164: PRES,
    adminActorUid: 'admin',
  });
  const b = await setupMosqueAndFirstPresident(store, {
    institutionName: 'Masjid B',
    presidentPhoneE164: PRES_B,
    adminActorUid: 'admin',
  });
  await claimInvitesOnSignIn(store, { firebaseUid: 'presA', phoneE164: PRES });
  await claimInvitesOnSignIn(store, { firebaseUid: 'presB', phoneE164: PRES_B });
  const call = (uid: string, inst: string, method: 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) =>
    app.inject({
      method,
      url,
      headers: { authorization: `Bearer test:${uid}`, 'x-institution-id': inst },
      payload,
    });
  const invite = async (phone: string, role: string, canApproveVouchers?: boolean) =>
    call('presA', a.institution.id, 'POST', '/api/v1/members/invites', { phoneE164: phone, role, canApproveVouchers });
  return { store, app, a, b, call, invite };
}

test('invite edit: president changes role and approval flag, audited', async () => {
  const { store, app, a, call, invite } = await setup();
  try {
    const id = (await invite(INVITEE, 'treasurer')).json().invite.id;
    const res = await call('presA', a.institution.id, 'PATCH', `/api/v1/members/invites/${id}`, {
      role: 'committee',
      canApproveVouchers: true,
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().invite.role, 'committee');
    assert.equal(res.json().invite.canApproveVouchers, true);
    const audit = store.audits.find((e) => e.action === 'invite.update');
    assert.ok(audit);
    assert.equal(audit.entityId, id);
    assert.ok(audit.actorUserId);
  } finally {
    await app.close();
  }
});

test('invite edit: a committee-to-treasurer change clears the approval flag', async () => {
  const { app, a, call, invite } = await setup();
  try {
    const id = (await invite(INVITEE, 'committee', true)).json().invite.id;
    const res = await call('presA', a.institution.id, 'PATCH', `/api/v1/members/invites/${id}`, { role: 'treasurer' });
    assert.equal(res.json().invite.canApproveVouchers, false);
  } finally {
    await app.close();
  }
});

test('invite edit: after the invite is claimed it is 404', async () => {
  const { store, app, a, call, invite } = await setup();
  try {
    const id = (await invite(INVITEE, 'treasurer')).json().invite.id;
    await claimInvitesOnSignIn(store, { firebaseUid: 'inv1', phoneE164: INVITEE });
    const res = await call('presA', a.institution.id, 'PATCH', `/api/v1/members/invites/${id}`, { role: 'committee' });
    assert.equal(res.statusCode, 404);
    const del = await call('presA', a.institution.id, 'DELETE', `/api/v1/members/invites/${id}`);
    assert.equal(del.statusCode, 404);
  } finally {
    await app.close();
  }
});

test('invite cancel: claiming afterwards joins nothing, and the cancel is audited', async () => {
  const { store, app, a, call, invite } = await setup();
  try {
    const id = (await invite(INVITEE, 'treasurer')).json().invite.id;
    const del = await call('presA', a.institution.id, 'DELETE', `/api/v1/members/invites/${id}`);
    assert.equal(del.statusCode, 200);
    assert.equal(store.invites.get(id)?.status, 'cancelled');
    assert.deepEqual(await claimInvitesOnSignIn(store, { firebaseUid: 'inv1', phoneE164: INVITEE }), []);
    const audit = store.audits.find((e) => e.action === 'invite.cancel');
    assert.ok(audit && audit.entityId === id && audit.actorUserId);
    // The phone can be invited again after a cancel.
    assert.equal((await invite(INVITEE, 'treasurer')).statusCode, 201);
  } finally {
    await app.close();
  }
});

test('invite edit/cancel: a treasurer gets 403', async () => {
  const { store, app, a, call, invite } = await setup();
  try {
    const id = (await invite(INVITEE, 'treasurer')).json().invite.id;
    await invite(TREAS, 'treasurer');
    await claimInvitesOnSignIn(store, { firebaseUid: 'treas', phoneE164: TREAS });
    const patch = await call('treas', a.institution.id, 'PATCH', `/api/v1/members/invites/${id}`, {
      role: 'committee',
    });
    assert.equal(patch.statusCode, 403);
    const del = await call('treas', a.institution.id, 'DELETE', `/api/v1/members/invites/${id}`);
    assert.equal(del.statusCode, 403);
    assert.equal(store.invites.get(id)?.status, 'pending');
  } finally {
    await app.close();
  }
});

test("invite edit/cancel: another masjid's president cannot reach this masjid's invite", async () => {
  const { store, app, b, call, invite } = await setup();
  try {
    const id = (await invite(INVITEE, 'treasurer')).json().invite.id;
    const patch = await call('presB', b.institution.id, 'PATCH', `/api/v1/members/invites/${id}`, {
      role: 'committee',
    });
    assert.equal(patch.statusCode, 404);
    const del = await call('presB', b.institution.id, 'DELETE', `/api/v1/members/invites/${id}`);
    assert.equal(del.statusCode, 404);
    assert.equal(store.invites.get(id)?.role, 'treasurer');
    assert.equal(store.invites.get(id)?.status, 'pending');
  } finally {
    await app.close();
  }
});

test('invite edit/cancel: a malformed id is 404', async () => {
  const { app, a, call } = await setup();
  try {
    assert.equal((await call('presA', a.institution.id, 'PATCH', '/api/v1/members/invites/nope', {})).statusCode, 404);
    assert.equal((await call('presA', a.institution.id, 'DELETE', '/api/v1/members/invites/nope')).statusCode, 404);
  } finally {
    await app.close();
  }
});

test('invite: president role cannot be invited or edited into', async () => {
  const { app, a, call, invite } = await setup();
  try {
    const res = await invite(INVITEE, 'president');
    assert.equal(res.statusCode, 400);
    assert.equal(res.json().code, 'ROLE_NOT_ALLOWED');
    const id = (await invite(INVITEE, 'treasurer')).json().invite.id;
    const patch = await call('presA', a.institution.id, 'PATCH', `/api/v1/members/invites/${id}`, {
      role: 'president',
    });
    assert.equal(patch.statusCode, 400);
    assert.equal(patch.json().code, 'ROLE_NOT_ALLOWED');
  } finally {
    await app.close();
  }
});

test('invite: at most two vice presidents counting members and pending invites', async () => {
  const { store, app, a, call, invite } = await setup();
  try {
    assert.equal((await invite(INVITEE, 'vice_president')).statusCode, 201);
    await claimInvitesOnSignIn(store, { firebaseUid: 'vp1', phoneE164: INVITEE });
    assert.equal((await invite(INVITEE2, 'vice_president')).statusCode, 201);
    const third = await invite(INVITEE3, 'vice_president');
    assert.equal(third.statusCode, 409);
    assert.equal(third.json().code, 'VICE_PRESIDENT_LIMIT');
    // Editing another invite into vice president is also blocked; cancelling frees a slot.
    const tid = (await invite(INVITEE3, 'treasurer')).json().invite.id;
    const edit = await call('presA', a.institution.id, 'PATCH', `/api/v1/members/invites/${tid}`, {
      role: 'vice_president',
    });
    assert.equal(edit.statusCode, 409);
    assert.equal(edit.json().code, 'VICE_PRESIDENT_LIMIT');
    const vp2 = [...store.invites.values()].find((i) => i.phoneE164 === INVITEE2);
    assert.ok(vp2);
    await call('presA', a.institution.id, 'DELETE', `/api/v1/members/invites/${vp2.id}`);
    const ok = await call('presA', a.institution.id, 'PATCH', `/api/v1/members/invites/${tid}`, {
      role: 'vice_president',
    });
    assert.equal(ok.statusCode, 200);
    // A pending vice president invite can be edited without counting itself twice.
    const same = await call('presA', a.institution.id, 'PATCH', `/api/v1/members/invites/${tid}`, {
      canApproveVouchers: true,
    });
    assert.equal(same.statusCode, 200);
  } finally {
    await app.close();
  }
});

test('invite: an existing member of the masjid is 409 ALREADY_MEMBER; a duplicate is INVITE_EXISTS', async () => {
  const { store, app, invite } = await setup();
  try {
    const self = await invite(PRES, 'treasurer');
    assert.equal(self.statusCode, 409);
    assert.equal(self.json().code, 'ALREADY_MEMBER');
    assert.equal((await invite(INVITEE, 'treasurer')).statusCode, 201);
    const dup = await invite(INVITEE, 'committee');
    assert.equal(dup.statusCode, 409);
    assert.equal(dup.json().code, 'INVITE_EXISTS');
    assert.equal(store.invites.size, 3);
  } finally {
    await app.close();
  }
});

test('invite: phone strings with spaces or a missing plus are rejected, not fixed', async () => {
  const { store, app, invite } = await setup();
  try {
    for (const bad of ['+91 0000000038', '910000000038', '+91-0000000038', '+91000000003x']) {
      const res = await invite(bad, 'treasurer');
      assert.equal(res.statusCode, 400, bad);
      assert.equal(res.json().code, 'INVALID_PHONE');
    }
    assert.equal(store.invites.size, 2);
    void INVITEE4;
  } finally {
    await app.close();
  }
});

test('invite: surrounding whitespace in a phone is rejected, not trimmed', async () => {
  const { store, app, invite } = await setup();
  try {
    for (const bad of [' +910000000038', '+910000000038 ', '+910000000038\n']) {
      const res = await invite(bad, 'treasurer');
      assert.equal(res.statusCode, 400, JSON.stringify(bad));
      assert.equal(res.json().code, 'INVALID_PHONE');
    }
    assert.equal(store.invites.size, 2);
  } finally {
    await app.close();
  }
});

test('claim: an invite edited before the claim joins with the edited role', async () => {
  const { store, app, a, call, invite } = await setup();
  try {
    const id = (await invite(INVITEE, 'treasurer')).json().invite.id;
    await call('presA', a.institution.id, 'PATCH', `/api/v1/members/invites/${id}`, { role: 'vice_president' });
    const [m] = await claimInvitesOnSignIn(store, { firebaseUid: 'inv1', phoneE164: INVITEE });
    assert.equal(m.role, 'vice_president');
  } finally {
    await app.close();
  }
});

test('claim: an invite cancelled between the read and the write joins nothing', async () => {
  const { store, app, a, invite } = await setup();
  try {
    const id = (await invite(INVITEE, 'treasurer')).json().invite.id;
    const racing = Object.create(store) as InMemoryMemberStore;
    racing.findPendingInvitesByPhone = async (phone: string) => {
      const found = await store.findPendingInvitesByPhone(phone);
      await store.cancelInvite(id, a.institution.id);
      return found;
    };
    const joined = await claimInvitesOnSignIn(racing, { firebaseUid: 'inv1', phoneE164: INVITEE });
    assert.deepEqual(joined, []);
    assert.equal([...store.memberships.values()].filter((m) => m.role === 'treasurer').length, 0);
  } finally {
    await app.close();
  }
});

test('claim: two simultaneous claims of one invite create exactly one membership', async () => {
  const { store, app, invite } = await setup();
  try {
    await invite(INVITEE, 'treasurer');
    const results = await Promise.all([
      claimInvitesOnSignIn(store, { firebaseUid: 'inv1', phoneE164: INVITEE }),
      claimInvitesOnSignIn(store, { firebaseUid: 'inv2', phoneE164: INVITEE }),
    ]);
    assert.equal(results.flat().length, 1);
    assert.equal([...store.memberships.values()].filter((m) => m.role === 'treasurer').length, 1);
  } finally {
    await app.close();
  }
});

test('invite edit: a pending president invite cannot be edited or cancelled', async () => {
  const { store, app, a, call } = await setup();
  try {
    const pres = await store.createInvite({
      institutionId: a.institution.id,
      phoneE164: INVITEE4,
      role: 'president',
      canApproveVouchers: true,
      invitedByUserId: null,
    });
    const url = `/api/v1/members/invites/${pres.id}`;
    for (const payload of [{ canApproveVouchers: false }, { role: 'treasurer' }]) {
      const res = await call('presA', a.institution.id, 'PATCH', url, payload);
      assert.equal(res.statusCode, 400, res.body);
      assert.equal(res.json().code, 'ROLE_NOT_ALLOWED');
    }
    const del = await call('presA', a.institution.id, 'DELETE', url);
    assert.equal(del.statusCode, 400, del.body);
    assert.equal(del.json().code, 'ROLE_NOT_ALLOWED');
    const still = (await store.listInvites(a.institution.id)).find((i) => i.id === pres.id);
    assert.equal(still?.status, 'pending');
    assert.equal(still?.role, 'president');
    assert.equal(still?.canApproveVouchers, true);
  } finally {
    await app.close();
  }
});
