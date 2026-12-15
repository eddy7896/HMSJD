import { randomUUID } from 'node:crypto';
import type { Role } from '@hmsjd/permissions';
import type { MembershipRecord } from '../plugins/authGuard.ts';
import { ServiceError } from '../services/serviceError.ts';

export type StaffRole = Extract<Role, 'treasurer' | 'president' | 'vice_president' | 'committee'>;

export type InstitutionStatus = 'pending' | 'verified' | 'rejected';

export interface InstitutionRecord {
  id: string;
  name: string;
  adminUnitId: string | null;
  status: InstitutionStatus;
  statusReason: string | null;
  /** Set for masjids registered through the app; older ones have none. */
  town?: string | null;
}

export interface AppUserRecord {
  id: string;
  firebaseUid: string;
  phoneE164: string | null;
}

export interface InviteRecord {
  id: string;
  institutionId: string;
  phoneE164: string;
  role: StaffRole;
  canApproveVouchers: boolean;
  invitedByUserId: string | null;
  status: 'pending' | 'accepted' | 'revoked' | 'cancelled';
  acceptedByUserId: string | null;
}

export interface AuditRecord {
  institutionId: string;
  actorUserId: string;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, unknown>;
}

export interface RegisterInstitutionInput {
  name: string;
  town: string;
  firebaseUid: string;
  phoneE164: string;
}

export interface InviteLimitOptions {
  maxVicePresidents?: number;
}

export const vicePresidentLimitError = () =>
  new ServiceError('VICE_PRESIDENT_LIMIT', 409, 'A mosque can have at most two vice presidents');
export const inviteExistsError = () =>
  new ServiceError('INVITE_EXISTS', 409, 'A pending invite already exists for this phone number');

export interface MemberStore {
  createInstitution(name: string, adminUnitId?: string | null): Promise<InstitutionRecord>;
  upsertUser(firebaseUid: string, phoneE164: string | null): Promise<AppUserRecord>;
  findPendingInvite(institutionId: string, phoneE164: string): Promise<InviteRecord | null>;
  /**
   * Creates a pending invite. With `maxVicePresidents` the limit is checked and the row written in one
   * locked transaction (ServiceError VICE_PRESIDENT_LIMIT 409); a second pending invite for the same
   * phone is ServiceError INVITE_EXISTS 409.
   */
  createInvite(
    input: Omit<InviteRecord, 'id' | 'status' | 'acceptedByUserId'>,
    opts?: InviteLimitOptions,
  ): Promise<InviteRecord>;
  /**
   * Accepts one still-pending invite and creates or reactivates the membership with the role and flag the
   * invite holds at that moment, in one transaction. Null when the invite is no longer pending here
   * (cancelled, edited away, or already claimed). Throws VICE_PRESIDENT_LIMIT (invite stays pending) when
   * the claim would make a third vice president.
   */
  claimInvite(inviteId: string, institutionId: string, appUserId: string): Promise<MembershipRecord | null>;
  findPendingInvitesByPhone(phoneE164: string): Promise<InviteRecord[]>;
  markInviteAccepted(inviteId: string, appUserId: string): Promise<void>;
  upsertMembership(input: {
    institutionId: string;
    appUserId: string;
    role: StaffRole;
    canApproveVouchers: boolean;
  }): Promise<MembershipRecord>;
  findMembership(firebaseUid: string, institutionId: string): Promise<MembershipRecord | null>;
  listMemberships(institutionId: string): Promise<MembershipRecord[]>;
  /** The caller's own active memberships across mosques, with the mosque name. */
  listActiveMembershipsForUser(
    firebaseUid: string,
  ): Promise<Array<MembershipRecord & { institutionName: string; institutionStatus: InstitutionStatus }>>;
  listInvites(institutionId: string): Promise<InviteRecord[]>;
  revokeMembership(institutionId: string, appUserId: string): Promise<boolean>;
  /** Changes a still-pending invite of this mosque; null when it is not pending here. */
  updateInvite(
    id: string,
    institutionId: string,
    patch: { role?: StaffRole; canApproveVouchers?: boolean },
    opts?: InviteLimitOptions,
  ): Promise<InviteRecord | null>;
  /** Cancels a still-pending invite of this mosque; false when it is not pending here. */
  cancelInvite(id: string, institutionId: string): Promise<boolean>;
  /** True when a person with this verified phone holds an active membership in this mosque. */
  hasActiveMemberWithPhone(institutionId: string, phoneE164: string): Promise<boolean>;
  /** Active vice presidents plus pending vice president invites, leaving out one invite (an edit). */
  countVicePresidents(institutionId: string, exceptInviteId?: string): Promise<number>;
  appendAudit(event: AuditRecord): Promise<void>;
  /**
   * Registers a new mosque as `pending` with the caller as its president, in one transaction.
   * Throws ServiceError ALREADY_MEMBER or INVITE_PENDING (409).
   */
  registerInstitution(
    input: RegisterInstitutionInput,
  ): Promise<{ institution: InstitutionRecord; membership: MembershipRecord }>;
  setInstitutionStatus(
    id: string,
    status: 'verified' | 'rejected',
    reason: string | null,
    actorUid: string,
  ): Promise<void>;
  findInstitution(id: string): Promise<InstitutionRecord | null>;
  /** Every masjid with the given statuses (no personal data). For the platform owner's queue and CLI only. */
  listInstitutionsByStatus(statuses: readonly InstitutionStatus[]): Promise<InstitutionRecord[]>;
}

export const alreadyMemberError = () =>
  new ServiceError('ALREADY_MEMBER', 409, 'This person already belongs to a mosque.');
export const invitePendingError = () =>
  new ServiceError('INVITE_PENDING', 409, 'An invitation is waiting for this phone number.');

/**
 * In-memory MemberStore for isolated unit and route tests without PostgreSQL.
 */
export class InMemoryMemberStore implements MemberStore {
  readonly institutions = new Map<string, InstitutionRecord>();
  readonly usersByUid = new Map<string, AppUserRecord>();
  readonly invites = new Map<string, InviteRecord>();
  readonly memberships = new Map<string, MembershipRecord>();
  readonly audits: AuditRecord[] = [];
  private readonly registeredPhones = new Set<string>();

  async createInstitution(name: string, adminUnitId: string | null = null): Promise<InstitutionRecord> {
    const record: InstitutionRecord = { id: randomUUID(), name, adminUnitId, status: 'verified', statusReason: null };
    this.institutions.set(record.id, record);
    return record;
  }

  async upsertUser(firebaseUid: string, phoneE164: string | null): Promise<AppUserRecord> {
    const existing = this.usersByUid.get(firebaseUid);
    if (existing) {
      if (phoneE164 && !existing.phoneE164) {
        existing.phoneE164 = phoneE164;
      }
      return existing;
    }
    const created: AppUserRecord = { id: randomUUID(), firebaseUid, phoneE164 };
    this.usersByUid.set(firebaseUid, created);
    return created;
  }

  async findPendingInvite(institutionId: string, phoneE164: string): Promise<InviteRecord | null> {
    for (const invite of this.invites.values()) {
      if (invite.institutionId === institutionId && invite.phoneE164 === phoneE164 && invite.status === 'pending') {
        return invite;
      }
    }
    return null;
  }

  async createInvite(
    input: Omit<InviteRecord, 'id' | 'status' | 'acceptedByUserId'>,
    opts: InviteLimitOptions = {},
  ): Promise<InviteRecord> {
    if (await this.findPendingInvite(input.institutionId, input.phoneE164)) {
      throw inviteExistsError();
    }
    if (
      input.role === 'vice_president' &&
      opts.maxVicePresidents !== undefined &&
      (await this.countVicePresidents(input.institutionId)) >= opts.maxVicePresidents
    ) {
      throw vicePresidentLimitError();
    }
    const record: InviteRecord = {
      ...input,
      id: randomUUID(),
      status: 'pending',
      acceptedByUserId: null,
    };
    this.invites.set(record.id, record);
    return record;
  }

  async findPendingInvitesByPhone(phoneE164: string): Promise<InviteRecord[]> {
    return [...this.invites.values()].filter((i) => i.phoneE164 === phoneE164 && i.status === 'pending');
  }

  async markInviteAccepted(inviteId: string, appUserId: string): Promise<void> {
    const invite = this.invites.get(inviteId);
    if (invite) {
      invite.status = 'accepted';
      invite.acceptedByUserId = appUserId;
    }
  }

  async upsertMembership(input: {
    institutionId: string;
    appUserId: string;
    role: StaffRole;
    canApproveVouchers: boolean;
  }): Promise<MembershipRecord> {
    const key = `${input.institutionId}:${input.appUserId}`;
    const record: MembershipRecord = {
      institutionId: input.institutionId,
      appUserId: input.appUserId,
      role: input.role,
      canApproveVouchers: input.canApproveVouchers,
      active: true,
    };
    this.memberships.set(key, record);
    return record;
  }

  async findMembership(firebaseUid: string, institutionId: string): Promise<MembershipRecord | null> {
    const user = this.usersByUid.get(firebaseUid);
    if (!user) {
      return null;
    }
    return this.memberships.get(`${institutionId}:${user.id}`) ?? null;
  }

  async listMemberships(institutionId: string): Promise<MembershipRecord[]> {
    return [...this.memberships.values()].filter((m) => m.institutionId === institutionId);
  }

  async listActiveMembershipsForUser(
    firebaseUid: string,
  ): Promise<Array<MembershipRecord & { institutionName: string; institutionStatus: InstitutionStatus }>> {
    const user = this.usersByUid.get(firebaseUid);
    if (!user) return [];
    return [...this.memberships.values()]
      .filter((m) => m.appUserId === user.id && m.active)
      .map((m) => ({
        ...m,
        institutionName: this.institutions.get(m.institutionId)?.name ?? '',
        institutionStatus: this.institutions.get(m.institutionId)?.status ?? 'pending',
      }));
  }

  async listInvites(institutionId: string): Promise<InviteRecord[]> {
    return [...this.invites.values()].filter((i) => i.institutionId === institutionId);
  }

  async revokeMembership(institutionId: string, appUserId: string): Promise<boolean> {
    const key = `${institutionId}:${appUserId}`;
    const existing = this.memberships.get(key);
    if (!existing || !existing.active) {
      return false;
    }
    existing.active = false;
    return true;
  }

  async updateInvite(
    id: string,
    institutionId: string,
    patch: { role?: StaffRole; canApproveVouchers?: boolean },
    opts: InviteLimitOptions = {},
  ): Promise<InviteRecord | null> {
    const invite = this.invites.get(id);
    if (!invite || invite.institutionId !== institutionId || invite.status !== 'pending') {
      return null;
    }
    if (
      patch.role === 'vice_president' &&
      opts.maxVicePresidents !== undefined &&
      (await this.countVicePresidents(institutionId, id)) >= opts.maxVicePresidents
    ) {
      throw vicePresidentLimitError();
    }
    if (patch.role !== undefined) invite.role = patch.role;
    if (patch.canApproveVouchers !== undefined) invite.canApproveVouchers = patch.canApproveVouchers;
    return invite;
  }

  async claimInvite(inviteId: string, institutionId: string, appUserId: string): Promise<MembershipRecord | null> {
    const invite = this.invites.get(inviteId);
    if (!invite || invite.institutionId !== institutionId || invite.status !== 'pending') {
      return null;
    }
    if (invite.role === 'vice_president') {
      const others = [...this.memberships.values()].filter(
        (m) =>
          m.institutionId === institutionId && m.active && m.role === 'vice_president' && m.appUserId !== appUserId,
      ).length;
      const pendingOthers = await this.countPendingVicePresidentInvites(institutionId, inviteId);
      if (others + pendingOthers >= 2) {
        throw vicePresidentLimitError();
      }
    }
    invite.status = 'accepted';
    invite.acceptedByUserId = appUserId;
    const membership = await this.upsertMembership({
      institutionId,
      appUserId,
      role: invite.role,
      canApproveVouchers: invite.canApproveVouchers,
    });
    await this.appendAudit({
      institutionId,
      actorUserId: appUserId,
      action: 'member.invite_claimed',
      entityType: 'membership',
      entityId: inviteId,
      metadata: { role: invite.role },
    });
    return membership;
  }

  private async countPendingVicePresidentInvites(institutionId: string, exceptInviteId: string): Promise<number> {
    return [...this.invites.values()].filter(
      (i) =>
        i.institutionId === institutionId &&
        i.status === 'pending' &&
        i.role === 'vice_president' &&
        i.id !== exceptInviteId,
    ).length;
  }

  async cancelInvite(id: string, institutionId: string): Promise<boolean> {
    const invite = this.invites.get(id);
    if (!invite || invite.institutionId !== institutionId || invite.status !== 'pending') {
      return false;
    }
    invite.status = 'cancelled';
    return true;
  }

  async hasActiveMemberWithPhone(institutionId: string, phoneE164: string): Promise<boolean> {
    for (const m of this.memberships.values()) {
      if (m.institutionId !== institutionId || !m.active) continue;
      const user = [...this.usersByUid.values()].find((u) => u.id === m.appUserId);
      if (user?.phoneE164 === phoneE164) return true;
    }
    return false;
  }

  async countVicePresidents(institutionId: string, exceptInviteId?: string): Promise<number> {
    const members = [...this.memberships.values()].filter(
      (m) => m.institutionId === institutionId && m.active && m.role === 'vice_president',
    ).length;
    const invites = [...this.invites.values()].filter(
      (i) =>
        i.institutionId === institutionId &&
        i.status === 'pending' &&
        i.role === 'vice_president' &&
        i.id !== exceptInviteId,
    ).length;
    return members + invites;
  }

  async appendAudit(event: AuditRecord): Promise<void> {
    this.audits.push(event);
  }

  async registerInstitution(
    input: RegisterInstitutionInput,
  ): Promise<{ institution: InstitutionRecord; membership: MembershipRecord }> {
    const existing = this.usersByUid.get(input.firebaseUid);
    if (existing && [...this.memberships.values()].some((m) => m.appUserId === existing.id && m.active)) {
      throw alreadyMemberError();
    }
    if ((await this.findPendingInvitesByPhone(input.phoneE164)).length > 0) {
      throw invitePendingError();
    }
    const user = await this.upsertUser(input.firebaseUid, input.phoneE164);
    // The same verified phone on another sign-in that already registered a mosque.
    if (this.registeredPhones.has(input.phoneE164)) {
      throw alreadyMemberError();
    }
    this.registeredPhones.add(input.phoneE164);
    const institution: InstitutionRecord = {
      id: randomUUID(),
      name: input.name,
      adminUnitId: null,
      status: 'pending',
      statusReason: null,
      town: input.town,
    };
    this.institutions.set(institution.id, institution);
    const membership = await this.upsertMembership({
      institutionId: institution.id,
      appUserId: user.id,
      role: 'president',
      canApproveVouchers: true,
    });
    await this.appendAudit({
      institutionId: institution.id,
      actorUserId: user.id,
      action: 'institution.register',
      entityType: 'institution',
      entityId: institution.id,
      metadata: { town: input.town },
    });
    return { institution, membership };
  }

  async setInstitutionStatus(
    id: string,
    status: 'verified' | 'rejected',
    reason: string | null,
    actorUid: string,
  ): Promise<void> {
    const inst = this.institutions.get(id);
    if (!inst) {
      throw new ServiceError('INSTITUTION_NOT_FOUND', 404, 'Mosque not found.');
    }
    inst.status = status;
    inst.statusReason = reason;
    await this.appendAudit({
      institutionId: id,
      actorUserId: this.usersByUid.get(actorUid)?.id ?? actorUid,
      action: status === 'verified' ? 'institution.verify' : 'institution.reject',
      entityType: 'institution',
      entityId: id,
      metadata: { reason },
    });
  }

  async findInstitution(id: string): Promise<InstitutionRecord | null> {
    return this.institutions.get(id) ?? null;
  }

  async listInstitutionsByStatus(statuses: readonly InstitutionStatus[]): Promise<InstitutionRecord[]> {
    return [...this.institutions.values()].filter((i) => statuses.includes(i.status)).map((i) => ({ ...i }));
  }
}
