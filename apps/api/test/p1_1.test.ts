import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.ts';
import { InMemoryMemberStore } from '../src/repositories/memberRepository.ts';
import { setupMosqueAndFirstPresident } from '../src/services/memberService.ts';

const PRESIDENT_PHONE = '+911000000001';
const TREASURER_PHONE = '+911000000002';

test('P1-1: mosque setup, president invites treasurer, treasurer signs in, and revocation takes effect immediately', async () => {
  const store = new InMemoryMemberStore();
  const app = await buildApp({
    nodeEnv: 'test',
    allowTestTokens: true,
    memberStore: store,
  });

  try {
    // 1. Platform admin sets up mosque and first president
    const { institution } = await setupMosqueAndFirstPresident(store, {
      institutionName: 'Masjid Noor',
      presidentPhoneE164: PRESIDENT_PHONE,
      adminActorUid: 'admin-1',
    });

    // 2. President signs in for the first time and claims invite
    const presClaim = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/claim-invites',
      headers: {
        authorization: `Bearer test:pres-uid-1|${PRESIDENT_PHONE}`,
      },
    });
    assert.equal(presClaim.statusCode, 200);
    const presMemberships = presClaim.json().memberships;
    assert.equal(presMemberships.length, 1);
    assert.equal(presMemberships[0].role, 'president');
    assert.equal(presMemberships[0].institutionId, institution.id);

    // 3. President invites treasurer by phone
    const inviteRes = await app.inject({
      method: 'POST',
      url: '/api/v1/members/invites',
      headers: {
        authorization: `Bearer test:pres-uid-1`,
        'x-institution-id': institution.id,
      },
      payload: {
        phoneE164: TREASURER_PHONE,
        role: 'treasurer',
      },
    });
    assert.equal(inviteRes.statusCode, 201);
    assert.equal(inviteRes.json().invite.role, 'treasurer');

    // 4. Treasurer signs in and claims invite
    const treasClaim = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/claim-invites',
      headers: {
        authorization: `Bearer test:treas-uid-1|${TREASURER_PHONE}`,
      },
    });
    assert.equal(treasClaim.statusCode, 200);
    const treasMembership = treasClaim.json().memberships[0];
    assert.equal(treasMembership.role, 'treasurer');

    // 5. Treasurer can access /api/v1/me, but cannot invite members (403)
    const treasMe = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: {
        authorization: 'Bearer test:treas-uid-1',
        'x-institution-id': institution.id,
      },
    });
    assert.equal(treasMe.statusCode, 200);
    assert.equal(treasMe.json().role, 'treasurer');

    const treasInviteAttempt = await app.inject({
      method: 'POST',
      url: '/api/v1/members/invites',
      headers: {
        authorization: 'Bearer test:treas-uid-1',
        'x-institution-id': institution.id,
      },
      payload: { phoneE164: '+911000000003', role: 'committee' },
    });
    assert.equal(treasInviteAttempt.statusCode, 403);

    // 6. President revokes treasurer; next request is denied immediately
    const revokeRes = await app.inject({
      method: 'POST',
      url: `/api/v1/members/${treasMembership.appUserId}/revoke`,
      headers: {
        authorization: 'Bearer test:pres-uid-1',
        'x-institution-id': institution.id,
      },
    });
    assert.equal(revokeRes.statusCode, 200);
    assert.equal(revokeRes.json().revoked, true);

    const treasAfterRevoke = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: {
        authorization: 'Bearer test:treas-uid-1',
        'x-institution-id': institution.id,
      },
    });
    assert.equal(treasAfterRevoke.statusCode, 403);
    assert.equal(treasAfterRevoke.json().code, 'FORBIDDEN');
  } finally {
    await app.close();
  }
});
