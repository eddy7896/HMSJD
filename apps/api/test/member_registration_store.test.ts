import assert from 'node:assert/strict';
import test from 'node:test';
import { InMemoryMemberStore } from '../src/repositories/memberRepository.ts';

const input = { name: 'Test Masjid', town: 'Testville', firebaseUid: 'uid-reg-1', phoneE164: '+15550100001' };

test('registerInstitution creates a pending institution and an active president who can approve', async () => {
  const s = new InMemoryMemberStore();
  const { institution, membership } = await s.registerInstitution(input);
  assert.equal(institution.status, 'pending');
  assert.equal(institution.statusReason, null);
  assert.equal(membership.role, 'president');
  assert.equal(membership.canApproveVouchers, true);
  assert.equal(membership.active, true);
  assert.equal((await s.findInstitution(institution.id))?.status, 'pending');
  assert.ok(s.audits.some((a) => a.action === 'institution.register' && a.institutionId === institution.id));
});

test('registerInstitution rejects a second registration by the same uid with ALREADY_MEMBER', async () => {
  const s = new InMemoryMemberStore();
  await s.registerInstitution(input);
  await assert.rejects(
    s.registerInstitution({ ...input, name: 'Another' }),
    (e: { code?: string; statusCode?: number }) => e.code === 'ALREADY_MEMBER' && e.statusCode === 409,
  );
});

test('registerInstitution rejects a phone with a pending invite with INVITE_PENDING', async () => {
  const s = new InMemoryMemberStore();
  const other = await s.createInstitution('Other');
  await s.createInvite({
    institutionId: other.id,
    phoneE164: input.phoneE164,
    role: 'treasurer',
    canApproveVouchers: false,
    invitedByUserId: null,
  });
  await assert.rejects(
    s.registerInstitution(input),
    (e: { code?: string; statusCode?: number }) => e.code === 'INVITE_PENDING' && e.statusCode === 409,
  );
});

test('setInstitutionStatus changes status, keeps the reason and appends an audit event', async () => {
  const s = new InMemoryMemberStore();
  const { institution } = await s.registerInstitution(input);
  await s.setInstitutionStatus(institution.id, 'rejected', 'not a masjid', input.firebaseUid);
  const found = await s.findInstitution(institution.id);
  assert.equal(found?.status, 'rejected');
  assert.equal(found?.statusReason, 'not a masjid');
  assert.ok(s.audits.some((a) => a.action === 'institution.reject'));
  await s.setInstitutionStatus(institution.id, 'verified', null, input.firebaseUid);
  assert.equal((await s.findInstitution(institution.id))?.status, 'verified');
  assert.ok(s.audits.some((a) => a.action === 'institution.verify'));
});

test('createInstitution still creates verified institutions', async () => {
  const s = new InMemoryMemberStore();
  const inst = await s.createInstitution('Seed Masjid');
  assert.equal(inst.status, 'verified');
  assert.equal(inst.statusReason, null);
  assert.equal(await s.findInstitution('00000000-0000-0000-0000-000000000000'), null);
});

test('claimInvite writes exactly one member.invite_claimed audit row itself', async () => {
  const s = new InMemoryMemberStore();
  const inst = await s.createInstitution('Claim Audit');
  const invite = await s.createInvite({
    institutionId: inst.id,
    phoneE164: input.phoneE164,
    role: 'treasurer',
    canApproveVouchers: false,
    invitedByUserId: null,
  });
  const user = await s.upsertUser('uid-claim-1', input.phoneE164);
  await s.claimInvite(invite.id, inst.id, user.id);
  assert.equal(s.audits.filter((a) => a.action === 'member.invite_claimed').length, 1);
  assert.equal(await s.claimInvite(invite.id, inst.id, user.id), null);
  assert.equal(s.audits.filter((a) => a.action === 'member.invite_claimed').length, 1);
});

test('registerInstitution rejects a second uid on a phone that already registered a mosque', async () => {
  const s = new InMemoryMemberStore();
  await s.registerInstitution(input);
  await assert.rejects(
    s.registerInstitution({ ...input, firebaseUid: 'uid-reg-other', name: 'Again' }),
    (e: { code?: string; statusCode?: number }) => e.code === 'ALREADY_MEMBER' && e.statusCode === 409,
  );
});
