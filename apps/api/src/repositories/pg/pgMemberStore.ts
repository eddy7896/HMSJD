import type { Pool } from 'pg';
import { appendAuditEvent, queryAmbient, withCallerTransaction, withTenantTransaction } from '../../db/tenantTx.ts';
import type { MembershipRecord } from '../../plugins/authGuard.ts';
import type {
  AppUserRecord,
  AuditRecord,
  InstitutionRecord,
  InviteRecord,
  MemberStore,
  StaffRole,
} from '../memberRepository.ts';

interface InviteRow {
  id: string;
  institution_id: string;
  phone_e164: string;
  role: StaffRole;
  can_approve_vouchers: boolean;
  invited_by_user_id: string | null;
  status: InviteRecord['status'];
  accepted_by_user_id: string | null;
}

interface MembershipRow {
  institution_id: string;
  app_user_id: string;
  role: StaffRole;
  can_approve_vouchers: boolean;
  active: boolean;
}

const toInvite = (r: InviteRow): InviteRecord => ({
  id: r.id,
  institutionId: r.institution_id,
  phoneE164: r.phone_e164,
  role: r.role,
  canApproveVouchers: r.can_approve_vouchers,
  invitedByUserId: r.invited_by_user_id,
  status: r.status,
  acceptedByUserId: r.accepted_by_user_id,
});

const toMembership = (r: MembershipRow): MembershipRecord => ({
  institutionId: r.institution_id,
  appUserId: r.app_user_id,
  role: r.role,
  canApproveVouchers: r.can_approve_vouchers,
  active: r.active,
});

const INVITE_COLS =
  'id, institution_id, phone_e164, role, can_approve_vouchers, invited_by_user_id, status, accepted_by_user_id';
const MEMBERSHIP_COLS = 'institution_id, app_user_id, role, can_approve_vouchers, active';

/** MemberStore on PostgreSQL. Every query runs under row-level security as the API role. */
export class PgMemberStore implements MemberStore {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  async createInstitution(name: string, adminUnitId: string | null = null): Promise<InstitutionRecord> {
    const { rows } = await queryAmbient<{ id: string }>(
      this.pool,
      'INSERT INTO institution (name, admin_unit_id) VALUES ($1, $2) RETURNING id',
      [name, adminUnitId],
    );
    return { id: rows[0].id, name, adminUnitId };
  }

  async upsertUser(firebaseUid: string, phoneE164: string | null): Promise<AppUserRecord> {
    const { rows } = await queryAmbient<{ id: string; firebase_uid: string; phone_e164: string | null }>(
      this.pool,
      `INSERT INTO app_user (firebase_uid, phone_e164) VALUES ($1, $2)
       ON CONFLICT (firebase_uid) DO UPDATE SET phone_e164 = COALESCE(app_user.phone_e164, EXCLUDED.phone_e164)
       RETURNING id, firebase_uid, phone_e164`,
      [firebaseUid, phoneE164],
    );
    return { id: rows[0].id, firebaseUid: rows[0].firebase_uid, phoneE164: rows[0].phone_e164 };
  }

  async findPendingInvite(institutionId: string, phoneE164: string): Promise<InviteRecord | null> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<InviteRow>(
        `SELECT ${INVITE_COLS} FROM member_invite WHERE institution_id = $1 AND phone_e164 = $2 AND status = 'pending'`,
        [institutionId, phoneE164],
      );
      return rows[0] ? toInvite(rows[0]) : null;
    });
  }

  async createInvite(input: Omit<InviteRecord, 'id' | 'status' | 'acceptedByUserId'>): Promise<InviteRecord> {
    return withTenantTransaction(this.pool, input.institutionId, async (c) => {
      const { rows } = await c.query<InviteRow>(
        `INSERT INTO member_invite (institution_id, phone_e164, role, can_approve_vouchers, invited_by_user_id)
         VALUES ($1, $2, $3, $4, $5) RETURNING ${INVITE_COLS}`,
        [input.institutionId, input.phoneE164, input.role, input.canApproveVouchers, input.invitedByUserId],
      );
      return toInvite(rows[0]);
    });
  }

  async findPendingInvitesByPhone(phoneE164: string): Promise<InviteRecord[]> {
    return withCallerTransaction(this.pool, { phoneE164 }, async (c) => {
      const { rows } = await c.query<InviteRow>(
        `SELECT ${INVITE_COLS} FROM member_invite WHERE phone_e164 = $1 AND status = 'pending' ORDER BY created_at`,
        [phoneE164],
      );
      return rows.map(toInvite);
    });
  }

  async markInviteAccepted(inviteId: string, appUserId: string): Promise<void> {
    // The accepting person's own verified phone is what lets the policy match their invite.
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `SELECT set_config('app.phone_e164', COALESCE((SELECT phone_e164 FROM app_user WHERE id = $1), ''), true)`,
        [appUserId],
      );
      await client.query(
        `UPDATE member_invite SET status = 'accepted', accepted_by_user_id = $2, accepted_at = now()
         WHERE id = $1 AND status = 'pending'`,
        [inviteId, appUserId],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async upsertMembership(input: {
    institutionId: string;
    appUserId: string;
    role: StaffRole;
    canApproveVouchers: boolean;
  }): Promise<MembershipRecord> {
    return withTenantTransaction(this.pool, input.institutionId, async (c) => {
      const { rows } = await c.query<MembershipRow>(
        `INSERT INTO membership (institution_id, app_user_id, role, can_approve_vouchers, active)
         VALUES ($1, $2, $3, $4, true)
         ON CONFLICT (institution_id, app_user_id)
         DO UPDATE SET role = EXCLUDED.role, can_approve_vouchers = EXCLUDED.can_approve_vouchers, active = true,
                       version = membership.version + 1
         RETURNING ${MEMBERSHIP_COLS}`,
        [input.institutionId, input.appUserId, input.role, input.canApproveVouchers],
      );
      return toMembership(rows[0]);
    });
  }

  async findMembership(firebaseUid: string, institutionId: string): Promise<MembershipRecord | null> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<MembershipRow>(
        `SELECT m.institution_id, m.app_user_id, m.role, m.can_approve_vouchers, m.active
         FROM membership m JOIN app_user u ON u.id = m.app_user_id
         WHERE u.firebase_uid = $1 AND m.institution_id = $2`,
        [firebaseUid, institutionId],
      );
      return rows[0] ? toMembership(rows[0]) : null;
    });
  }

  async listMemberships(institutionId: string): Promise<MembershipRecord[]> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<MembershipRow>(
        `SELECT ${MEMBERSHIP_COLS} FROM membership WHERE institution_id = $1 ORDER BY created_at`,
        [institutionId],
      );
      return rows.map(toMembership);
    });
  }

  async listActiveMembershipsForUser(
    firebaseUid: string,
  ): Promise<Array<MembershipRecord & { institutionName: string }>> {
    return withCallerTransaction(this.pool, { firebaseUid }, async (c) => {
      const { rows } = await c.query<MembershipRow & { institution_name: string }>(
        `SELECT m.institution_id, m.app_user_id, m.role, m.can_approve_vouchers, m.active, i.name AS institution_name
         FROM membership m
         JOIN app_user u ON u.id = m.app_user_id
         JOIN institution i ON i.id = m.institution_id
         WHERE u.firebase_uid = $1 AND m.active = true
         ORDER BY m.created_at`,
        [firebaseUid],
      );
      return rows.map((r) => ({ ...toMembership(r), institutionName: r.institution_name }));
    });
  }

  async listInvites(institutionId: string): Promise<InviteRecord[]> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<InviteRow>(
        `SELECT ${INVITE_COLS} FROM member_invite WHERE institution_id = $1 ORDER BY created_at`,
        [institutionId],
      );
      return rows.map(toInvite);
    });
  }

  async revokeMembership(institutionId: string, appUserId: string): Promise<boolean> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const res = await c.query(
        `UPDATE membership SET active = false, version = version + 1
         WHERE institution_id = $1 AND app_user_id = $2 AND active = true`,
        [institutionId, appUserId],
      );
      return (res.rowCount ?? 0) > 0;
    });
  }

  async appendAudit(event: AuditRecord): Promise<void> {
    await appendAuditEvent(this.pool, event);
  }
}
