import type { MembershipRecord } from '../plugins/authGuard.ts';
import type { InstitutionRecord, InviteRecord, MemberStore, StaffRole } from '../repositories/memberRepository.ts';

const E164_RE = /^\+[1-9]\d{6,14}$/;
const ALLOWED_STAFF_ROLES = new Set<StaffRole>(['treasurer', 'president', 'vice_president', 'committee']);

export class ServiceError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code: string, statusCode: number, message: string) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

/**
 * Validates an E.164 phone number string.
 */
export function assertE164(phoneE164: string): string {
  const trimmed = phoneE164.trim();
  if (!E164_RE.test(trimmed)) {
    throw new ServiceError('INVALID_PHONE', 400, 'Phone number must be in E.164 format');
  }
  return trimmed;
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
  const phone = assertE164(input.phoneE164);

  const existing = await store.findPendingInvite(input.institutionId, phone);
  if (existing) {
    throw new ServiceError('INVITE_EXISTS', 409, 'A pending invite already exists for this phone number');
  }

  const canApprove = input.role === 'committee' ? Boolean(input.canApproveVouchers) : false;
  const invite = await store.createInvite({
    institutionId: input.institutionId,
    phoneE164: phone,
    role: input.role,
    canApproveVouchers: canApprove,
    invitedByUserId: input.actorUserId,
  });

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
    const membership = await store.upsertMembership({
      institutionId: invite.institutionId,
      appUserId: user.id,
      role: invite.role,
      canApproveVouchers: invite.canApproveVouchers,
    });
    await store.markInviteAccepted(invite.id, user.id);
    await store.appendAudit({
      institutionId: invite.institutionId,
      actorUserId: user.id,
      action: 'member.invite_claimed',
      entityType: 'membership',
      entityId: invite.id,
      metadata: { role: invite.role },
    });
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
