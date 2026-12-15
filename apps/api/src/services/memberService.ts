import type { MembershipRecord } from '../plugins/authGuard.ts';
import type { InstitutionRecord, InviteRecord, MemberStore, StaffRole } from '../repositories/memberRepository.ts';
import { ServiceError } from './serviceError.ts';

const E164_RE = /^\+[1-9]\d{6,14}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_VICE_PRESIDENTS = 2;
const ALLOWED_STAFF_ROLES = new Set<StaffRole>(['treasurer', 'president', 'vice_president', 'committee']);

export { ServiceError };

/**
 * Validates an E.164 phone number string.
 */
export function assertE164(phoneE164: string): string {
  if (!E164_RE.test(phoneE164)) {
    throw new ServiceError('INVALID_PHONE', 400, 'Phone number must be in E.164 format');
  }
  return phoneE164;
}

/**
 * Platform admin creates an institution and invites its first president (ADR-0003).
 */
export async function setupMosqueAndFirstPresident(
  store: MemberStore,
  input: { institutionName: string; presidentPhoneE164: string; adminActorUid: string },
): Promise<{ institution: InstitutionRecord; invite: InviteRecord }> {
  const name = input.institutionName.trim();
  if (!name) {
    throw new ServiceError('INVALID_NAME', 400, 'Institution name is required');
  }
  const phone = assertE164(input.presidentPhoneE164);
  const adminUser = await store.upsertUser(input.adminActorUid, null);
  const institution = await store.createInstitution(name);

  const invite = await store.createInvite({
    institutionId: institution.id,
    phoneE164: phone,
    role: 'president',
    canApproveVouchers: false,
    invitedByUserId: adminUser.id,
  });

  await store.appendAudit({
    institutionId: institution.id,
    actorUserId: adminUser.id,
    action: 'mosque.setup',
    entityType: 'institution',
    entityId: institution.id,
    metadata: { inviteId: invite.id, role: 'president' },
  });

  return { institution, invite };
}

/**
 * President invites a staff member by phone number (ADR-0002, ADR-0003).
 */
export async function inviteMember(
  store: MemberStore,
  input: {
    institutionId: string;
    actorUserId: string;
    phoneE164: string;
    role: StaffRole;
    canApproveVouchers?: boolean;
  },
): Promise<InviteRecord> {
  if (!ALLOWED_STAFF_ROLES.has(input.role)) {
    throw new ServiceError('INVALID_ROLE', 400, 'Role must be treasurer, president, vice president, or committee');
  }
  if (input.role === 'president') {
    throw new ServiceError('ROLE_NOT_ALLOWED', 400, 'A mosque has exactly one president');
  }
  const phone = assertE164(input.phoneE164);

  if (await store.hasActiveMemberWithPhone(input.institutionId, phone)) {
    throw new ServiceError('ALREADY_MEMBER', 409, 'This person is already a member of this mosque');
  }
  const existing = await store.findPendingInvite(input.institutionId, phone);
  if (existing) {
    throw new ServiceError('INVITE_EXISTS', 409, 'A pending invite already exists for this phone number');
  }

  const canApprove = input.role === 'committee' ? Boolean(input.canApproveVouchers) : false;
  const invite = await store.createInvite(
    {
      institutionId: input.institutionId,
      phoneE164: phone,
      role: input.role,
      canApproveVouchers: canApprove,
      invitedByUserId: input.actorUserId,
    },
    { maxVicePresidents: MAX_VICE_PRESIDENTS },
  );

  await store.appendAudit({
    institutionId: input.institutionId,
    actorUserId: input.actorUserId,
    action: 'member.invite',
    entityType: 'member_invite',
    entityId: invite.id,
    metadata: { role: input.role, canApproveVouchers: canApprove },
  });

  return invite;
}

/** The first-president invite (from setup-mosque) is owner-managed: staff cannot change or cancel it. */
function assertNotPresidentInvite(invite: InviteRecord): void {
  if (invite.role === 'president') {
    throw new ServiceError('ROLE_NOT_ALLOWED', 400, 'The president invite cannot be changed here');
  }
}

/**
 * President edits a still-pending invite: its role and voucher approval flag.
 */
export async function updateInvite(
  store: MemberStore,
  input: {
    institutionId: string;
    actorUserId: string;
    inviteId: string;
    role?: StaffRole;
    canApproveVouchers?: boolean;
  },
): Promise<InviteRecord> {
  if (input.role !== undefined) {
    if (input.role === 'president') {
      throw new ServiceError('ROLE_NOT_ALLOWED', 400, 'A mosque has exactly one president');
    }
    if (!ALLOWED_STAFF_ROLES.has(input.role)) {
      throw new ServiceError('INVALID_ROLE', 400, 'Role must be treasurer, vice president, or committee');
    }
  }
  if (!UUID_RE.test(input.inviteId)) {
    throw new ServiceError('INVITE_NOT_FOUND', 404, 'Pending invite not found');
  }
  const current = (await store.listInvites(input.institutionId)).find((i) => i.id === input.inviteId);
  if (!current || current.status !== 'pending') {
    throw new ServiceError('INVITE_NOT_FOUND', 404, 'Pending invite not found');
  }
  assertNotPresidentInvite(current);
  const role = input.role ?? current.role;
  const canApproveVouchers = role === 'committee' ? (input.canApproveVouchers ?? current.canApproveVouchers) : false;
  const updated = await store.updateInvite(
    input.inviteId,
    input.institutionId,
    { role, canApproveVouchers },
    {
      maxVicePresidents: MAX_VICE_PRESIDENTS,
    },
  );
  if (!updated) {
    throw new ServiceError('INVITE_NOT_FOUND', 404, 'Pending invite not found');
  }
  await store.appendAudit({
    institutionId: input.institutionId,
    actorUserId: input.actorUserId,
    action: 'invite.update',
    entityType: 'member_invite',
    entityId: updated.id,
    metadata: { role: updated.role, canApproveVouchers: updated.canApproveVouchers },
  });
  return updated;
}

/**
 * President cancels a still-pending invite; it can no longer be claimed.
 */
export async function cancelInvite(
  store: MemberStore,
  input: { institutionId: string; actorUserId: string; inviteId: string },
): Promise<void> {
  if (!UUID_RE.test(input.inviteId)) {
    throw new ServiceError('INVITE_NOT_FOUND', 404, 'Pending invite not found');
  }
  const current = (await store.listInvites(input.institutionId)).find((i) => i.id === input.inviteId);
  if (current && current.status === 'pending') assertNotPresidentInvite(current);
  const cancelled = await store.cancelInvite(input.inviteId, input.institutionId);
  if (!cancelled) {
    throw new ServiceError('INVITE_NOT_FOUND', 404, 'Pending invite not found');
  }
  await store.appendAudit({
    institutionId: input.institutionId,
    actorUserId: input.actorUserId,
    action: 'invite.cancel',
    entityType: 'member_invite',
    entityId: input.inviteId,
    metadata: {},
  });
}

/**
 * Binds any pending invites matching the verified sign-in phone number to the user's Firebase UID.
 */
export async function claimInvitesOnSignIn(
  store: MemberStore,
  input: { firebaseUid: string; phoneE164: string },
): Promise<MembershipRecord[]> {
  const phone = assertE164(input.phoneE164);
  const user = await store.upsertUser(input.firebaseUid, phone);
  const pending = await store.findPendingInvitesByPhone(phone);

  const bound: MembershipRecord[] = [];
  for (const invite of pending) {
    // One transaction per invite: a cancelled or edited invite is honoured, and it can only be claimed once.
    // A claim that would make a third vice president is skipped and the invite stays pending.
    let membership: MembershipRecord | null;
    try {
      membership = await store.claimInvite(invite.id, invite.institutionId, user.id);
    } catch (error) {
      if (error instanceof ServiceError && error.code === 'VICE_PRESIDENT_LIMIT') {
        continue;
      }
      throw error;
    }
    if (!membership) {
      continue;
    }
    bound.push(membership);
  }

  return bound;
}

/**
 * Revokes an active membership in the institution; takes effect on the next request.
 */
export async function revokeMember(
  store: MemberStore,
  input: { institutionId: string; actorUserId: string; targetAppUserId: string },
): Promise<void> {
  if (input.actorUserId === input.targetAppUserId) {
    throw new ServiceError('CANNOT_REVOKE_SELF', 400, 'Cannot revoke your own membership');
  }
  const revoked = await store.revokeMembership(input.institutionId, input.targetAppUserId);
  if (!revoked) {
    throw new ServiceError('MEMBERSHIP_NOT_FOUND', 404, 'Active membership not found');
  }
  await store.appendAudit({
    institutionId: input.institutionId,
    actorUserId: input.actorUserId,
    action: 'member.revoke',
    entityType: 'membership',
    entityId: null,
    metadata: { targetAppUserId: input.targetAppUserId },
  });
}
