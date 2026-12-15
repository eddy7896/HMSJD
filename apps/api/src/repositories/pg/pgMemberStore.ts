import type { Pool, PoolClient } from 'pg';
import {
  appendAuditEvent,
  queryAmbient,
  withCallerTransaction,
  withTenantTransaction,
  writeAuditEvent,
} from '../../db/tenantTx.ts';
import type { MembershipRecord } from '../../plugins/authGuard.ts';
import type {
  AppUserRecord,
  AuditRecord,
  InstitutionRecord,
  InviteLimitOptions,
  InviteRecord,
  InstitutionStatus,
  MemberStore,
  RegisterInstitutionInput,
  StaffRole,
} from '../memberRepository.ts';
import {
  alreadyMemberError,
  inviteExistsError,
  invitePendingError,
  vicePresidentLimitError,
} from '../memberRepository.ts';
import { ServiceError } from '../../services/serviceError.ts';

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

/** Serialises the writes that change a mosque's roster, so a count and the write after it cannot interleave. */
async function lockInstitution(c: PoolClient, institutionId: string): Promise<void> {
  await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [institutionId]);
}

async function countVicePresidentsIn(c: PoolClient, institutionId: string, exceptInviteId?: string): Promise<number> {
  const { rows } = await c.query<{ n: string }>(
    `SELECT (SELECT count(*) FROM membership WHERE institution_id = $1 AND active = true AND role = 'vice_president')
          + (SELECT count(*) FROM member_invite WHERE institution_id = $1 AND status = 'pending'
               AND role = 'vice_president' AND ($2::uuid IS NULL OR id <> $2::uuid)) AS n`,
    [institutionId, exceptInviteId ?? null],
  );
  return Number(rows[0].n);
}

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
    return { id: rows[0].id, name, adminUnitId, status: 'verified', statusReason: null };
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

  async createInvite(
    input: Omit<InviteRecord, 'id' | 'status' | 'acceptedByUserId'>,
    opts: InviteLimitOptions = {},
  ): Promise<InviteRecord> {
    try {
      return await withTenantTransaction(this.pool, input.institutionId, async (c) => {
        await lockInstitution(c, input.institutionId);
        if (input.role === 'vice_president' && opts.maxVicePresidents !== undefined) {
          if ((await countVicePresidentsIn(c, input.institutionId)) >= opts.maxVicePresidents) {
            throw vicePresidentLimitError();
          }
        }
        const { rows } = await c.query<InviteRow>(
          `INSERT INTO member_invite (institution_id, phone_e164, role, can_approve_vouchers, invited_by_user_id)
           VALUES ($1, $2, $3, $4, $5) RETURNING ${INVITE_COLS}`,
          [input.institutionId, input.phoneE164, input.role, input.canApproveVouchers, input.invitedByUserId],
        );
        return toInvite(rows[0]);
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw inviteExistsError();
      }
      throw error;
    }
  }

  async claimInvite(inviteId: string, institutionId: string, appUserId: string): Promise<MembershipRecord | null> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      await lockInstitution(c, institutionId);
      const { rows } = await c.query<InviteRow>(
        `UPDATE member_invite SET status = 'accepted', accepted_by_user_id = $3, accepted_at = now()
         WHERE id = $1 AND institution_id = $2 AND status = 'pending'
         RETURNING ${INVITE_COLS}`,
        [inviteId, institutionId, appUserId],
      );
      if (!rows[0]) {
        return null;
      }
      const invite = toInvite(rows[0]);
      if (invite.role === 'vice_president') {
        // Pending invites (this one is now accepted) and other active vice presidents hold the two slots.
        const { rows: n } = await c.query<{ n: string }>(
          `SELECT (SELECT count(*) FROM membership WHERE institution_id = $1 AND active = true
                     AND role = 'vice_president' AND app_user_id <> $2)
                + (SELECT count(*) FROM member_invite WHERE institution_id = $1 AND status = 'pending'
                     AND role = 'vice_president') AS n`,
          [institutionId, appUserId],
        );
        if (Number(n[0].n) >= 2) {
          throw vicePresidentLimitError();
        }
      }
      const m = await c.query<MembershipRow>(
        `INSERT INTO membership (institution_id, app_user_id, role, can_approve_vouchers, active)
         VALUES ($1, $2, $3, $4, true)
         ON CONFLICT (institution_id, app_user_id)
         DO UPDATE SET role = EXCLUDED.role, can_approve_vouchers = EXCLUDED.can_approve_vouchers, active = true,
                       version = membership.version + 1
         RETURNING ${MEMBERSHIP_COLS}`,
        [institutionId, appUserId, invite.role, invite.canApproveVouchers],
      );
      // Same transaction as the claim: no audit row means no membership.
      await writeAuditEvent(c, {
        institutionId,
        actorUserId: appUserId,
        action: 'member.invite_claimed',
        entityType: 'membership',
        entityId: inviteId,
        metadata: { role: invite.role },
      });
      return toMembership(m.rows[0]);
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
  ): Promise<Array<MembershipRecord & { institutionName: string; institutionStatus: InstitutionStatus }>> {
    return withCallerTransaction(this.pool, { firebaseUid }, async (c) => {
      const { rows } = await c.query<
        MembershipRow & { institution_name: string; institution_status: InstitutionStatus }
      >(
        `SELECT m.institution_id, m.app_user_id, m.role, m.can_approve_vouchers, m.active, i.name AS institution_name, i.status AS institution_status
         FROM membership m
         JOIN app_user u ON u.id = m.app_user_id
         JOIN institution i ON i.id = m.institution_id
         WHERE u.firebase_uid = $1 AND m.active = true
         ORDER BY m.created_at`,
        [firebaseUid],
      );
      return rows.map((r) => ({
        ...toMembership(r),
        institutionName: r.institution_name,
        institutionStatus: r.institution_status,
      }));
    });
  }

  async updateInvite(
    id: string,
    institutionId: string,
    patch: { role?: StaffRole; canApproveVouchers?: boolean },
    opts: InviteLimitOptions = {},
  ): Promise<InviteRecord | null> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      await lockInstitution(c, institutionId);
      if (patch.role === 'vice_president' && opts.maxVicePresidents !== undefined) {
        if ((await countVicePresidentsIn(c, institutionId, id)) >= opts.maxVicePresidents) {
          throw vicePresidentLimitError();
        }
      }
      const { rows } = await c.query<InviteRow>(
        `UPDATE member_invite
         SET role = COALESCE($3, role), can_approve_vouchers = COALESCE($4, can_approve_vouchers)
         WHERE id = $1 AND institution_id = $2 AND status = 'pending'
         RETURNING ${INVITE_COLS}`,
        [id, institutionId, patch.role ?? null, patch.canApproveVouchers ?? null],
      );
      return rows[0] ? toInvite(rows[0]) : null;
    });
  }

  async cancelInvite(id: string, institutionId: string): Promise<boolean> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const res = await c.query(
        `UPDATE member_invite SET status = 'cancelled' WHERE id = $1 AND institution_id = $2 AND status = 'pending'`,
        [id, institutionId],
      );
      return (res.rowCount ?? 0) > 0;
    });
  }

  async hasActiveMemberWithPhone(institutionId: string, phoneE164: string): Promise<boolean> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rowCount } = await c.query(
        `SELECT 1 FROM membership m JOIN app_user u ON u.id = m.app_user_id
         WHERE m.institution_id = $1 AND m.active = true AND u.phone_e164 = $2 LIMIT 1`,
        [institutionId, phoneE164],
      );
      return (rowCount ?? 0) > 0;
    });
  }

  async countVicePresidents(institutionId: string, exceptInviteId?: string): Promise<number> {
    return withTenantTransaction(this.pool, institutionId, (c) =>
      countVicePresidentsIn(c, institutionId, exceptInviteId),
    );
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

  async registerInstitution(
    input: RegisterInstitutionInput,
  ): Promise<{ institution: InstitutionRecord; membership: MembershipRecord }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.firebase_uid', $1, true), set_config('app.phone_e164', $2, true)`, [
        input.firebaseUid,
        input.phoneE164,
      ]);
      // One registration at a time per phone and per uid (always the phone first, so two requests cannot deadlock).
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`register:phone:${input.phoneE164}`]);
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`register:uid:${input.firebaseUid}`]);
      const user = await client.query<{ id: string }>(
        `INSERT INTO app_user (firebase_uid, phone_e164) VALUES ($1, $2)
         ON CONFLICT (firebase_uid) DO UPDATE SET phone_e164 = COALESCE(app_user.phone_e164, EXCLUDED.phone_e164)
         RETURNING id`,
        [input.firebaseUid, input.phoneE164],
      );
      const userId = user.rows[0].id;
      // Another sign-in (uid) with the same verified phone that already registered a mosque counts too.
      // (institution and app_user are readable by the API; other people's memberships are hidden by row-level security.)
      const byPhone = await client.query(
        `SELECT 1 FROM institution i JOIN app_user u ON u.id = i.registered_by_user_id
         WHERE u.phone_e164 = $1 AND u.id <> $2 LIMIT 1`,
        [input.phoneE164, userId],
      );
      if ((byPhone.rowCount ?? 0) > 0) {
        throw alreadyMemberError();
      }
      const active = await client.query('SELECT 1 FROM membership WHERE app_user_id = $1 AND active = true LIMIT 1', [
        userId,
      ]);
      if ((active.rowCount ?? 0) > 0) {
        throw alreadyMemberError();
      }
      const invites = await client.query(
        `SELECT 1 FROM member_invite WHERE phone_e164 = $1 AND status = 'pending' LIMIT 1`,
        [input.phoneE164],
      );
      if ((invites.rowCount ?? 0) > 0) {
        throw invitePendingError();
      }
      const inst = await client.query<{ id: string }>(
        `INSERT INTO institution (name, town, status, registered_by_user_id)
         VALUES ($1, $2, 'pending', $3) RETURNING id`,
        [input.name, input.town, userId],
      );
      const institutionId = inst.rows[0].id;
      await client.query(`SELECT set_config('app.institution_id', $1, true)`, [institutionId]);
      const m = await client.query<MembershipRow>(
        `INSERT INTO membership (institution_id, app_user_id, role, can_approve_vouchers, active)
         VALUES ($1, $2, 'president', true, true) RETURNING ${MEMBERSHIP_COLS}`,
        [institutionId, userId],
      );
      await writeAuditEvent(client, {
        institutionId,
        actorUserId: userId,
        action: 'institution.register',
        entityType: 'institution',
        entityId: institutionId,
        metadata: { town: input.town },
      });
      await client.query('COMMIT');
      return {
        institution: {
          id: institutionId,
          name: input.name,
          adminUnitId: null,
          status: 'pending',
          statusReason: null,
          town: input.town,
        },
        membership: toMembership(m.rows[0]),
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async setInstitutionStatus(
    id: string,
    status: 'verified' | 'rejected',
    reason: string | null,
    actorUid: string,
  ): Promise<void> {
    await withTenantTransaction(this.pool, id, async (c) => {
      const actor = await c.query<{ id: string }>('SELECT id FROM app_user WHERE firebase_uid = $1', [actorUid]);
      if (!actor.rows[0]) {
        throw new ServiceError('USER_NOT_FOUND', 404, 'Actor not found.');
      }
      const res = await c.query('UPDATE institution SET status = $2, status_reason = $3 WHERE id = $1', [
        id,
        status,
        reason,
      ]);
      if ((res.rowCount ?? 0) === 0) {
        throw new ServiceError('INSTITUTION_NOT_FOUND', 404, 'Mosque not found.');
      }
      await writeAuditEvent(c, {
        institutionId: id,
        actorUserId: actor.rows[0].id,
        action: status === 'verified' ? 'institution.verify' : 'institution.reject',
        entityType: 'institution',
        entityId: id,
        metadata: { reason },
      });
    });
  }

  async findInstitution(id: string): Promise<InstitutionRecord | null> {
    const { rows } = await queryAmbient<InstitutionRow>(
      this.pool,
      `SELECT ${INSTITUTION_COLS} FROM institution WHERE id = $1`,
      [id],
    );
    return rows[0] ? toInstitution(rows[0]) : null;
  }

  async listInstitutionsByStatus(statuses: readonly InstitutionStatus[]): Promise<InstitutionRecord[]> {
    // institution holds no personal data and has no row-level security; hmsjd_api may read it.
    const { rows } = await queryAmbient<InstitutionRow>(
      this.pool,
      `SELECT ${INSTITUTION_COLS} FROM institution WHERE status = ANY($1::text[]) ORDER BY created_at, id`,
      [statuses],
    );
    return rows.map(toInstitution);
  }
}

interface InstitutionRow {
  id: string;
  name: string;
  admin_unit_id: string | null;
  status: InstitutionStatus;
  status_reason: string | null;
  town: string | null;
}

const INSTITUTION_COLS = 'id, name, admin_unit_id, status, status_reason, town';

const toInstitution = (r: InstitutionRow): InstitutionRecord => ({
  id: r.id,
  name: r.name,
  adminUnitId: r.admin_unit_id,
  status: r.status,
  statusReason: r.status_reason,
  town: r.town,
});
