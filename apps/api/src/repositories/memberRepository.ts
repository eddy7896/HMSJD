import { randomUUID } from 'node:crypto';
import type { Role } from '@hmsjd/permissions';
import type { MembershipRecord } from '../plugins/authGuard.ts';

export type StaffRole = Extract<Role, 'treasurer' | 'president' | 'vice_president' | 'committee'>;

export interface InstitutionRecord {
  id: string;
  name: string;
  adminUnitId: string | null;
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
  status: 'pending' | 'accepted' | 'revoked';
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

export interface MemberStore {
  createInstitution(name: string, adminUnitId?: string | null): Promise<InstitutionRecord>;
  upsertUser(firebaseUid: string, phoneE164: string | null): Promise<AppUserRecord>;
  findPendingInvite(institutionId: string, phoneE164: string): Promise<InviteRecord | null>;
  createInvite(input: Omit<InviteRecord, 'id' | 'status' | 'acceptedByUserId'>): Promise<InviteRecord>;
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
  listActiveMembershipsForUser(firebaseUid: string): Promise<Array<MembershipRecord & { institutionName: string }>>;
  listInvites(institutionId: string): Promise<InviteRecord[]>;
  revokeMembership(institutionId: string, appUserId: string): Promise<boolean>;
  appendAudit(event: AuditRecord): Promise<void>;
}

/**
 * In-memory MemberStore for isolated unit and route tests without PostgreSQL.
 */
export class InMemoryMemberStore implements MemberStore {
  readonly institutions = new Map<string, InstitutionRecord>();
  readonly usersByUid = new Map<string, AppUserRecord>();
  readonly invites = new Map<string, InviteRecord>();
  readonly memberships = new Map<string, MembershipRecord>();
  readonly audits: AuditRecord[] = [];

  async createInstitution(name: string, adminUnitId: string | null = null): Promise<InstitutionRecord> {
    const record: InstitutionRecord = { id: randomUUID(), name, adminUnitId };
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

  async createInvite(input: Omit<InviteRecord, 'id' | 'status' | 'acceptedByUserId'>): Promise<InviteRecord> {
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
  ): Promise<Array<MembershipRecord & { institutionName: string }>> {
    const user = this.usersByUid.get(firebaseUid);
    if (!user) return [];
    return [...this.memberships.values()]
      .filter((m) => m.appUserId === user.id && m.active)
      .map((m) => ({ ...m, institutionName: this.institutions.get(m.institutionId)?.name ?? '' }));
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

  async appendAudit(event: AuditRecord): Promise<void> {
    this.audits.push(event);
  }
}
