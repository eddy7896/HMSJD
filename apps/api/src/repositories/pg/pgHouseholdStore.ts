import type { Pool } from 'pg';
import { toPaise } from '../../domain/money.ts';
import { appendAuditEvent, withTenantTransaction } from '../../db/tenantTx.ts';
import type { HouseholdRecord, HouseholdStore } from '../householdRepository.ts';
import type { AuditRecord } from '../memberRepository.ts';

interface Row {
  id: string;
  institution_id: string;
  head_name: string;
  lane: string;
  house_or_landmark: string;
  phone_e164: string | null;
  pledge_paise: string | null;
  welfare_flag: boolean;
  active: boolean;
  version: number;
}

const COLS =
  'id, institution_id, head_name, lane, house_or_landmark, phone_e164, pledge_paise, welfare_flag, active, version';

const toRecord = (r: Row): HouseholdRecord => ({
  id: r.id,
  institutionId: r.institution_id,
  headName: r.head_name,
  lane: r.lane,
  houseOrLandmark: r.house_or_landmark,
  phoneE164: r.phone_e164,
  pledgePaise: r.pledge_paise === null ? null : toPaise(Number(r.pledge_paise)),
  welfareFlag: r.welfare_flag,
  active: r.active,
  version: r.version,
});

const PATCH_COLUMNS = {
  headName: 'head_name',
  lane: 'lane',
  houseOrLandmark: 'house_or_landmark',
  phoneE164: 'phone_e164',
  pledgePaise: 'pledge_paise',
  welfareFlag: 'welfare_flag',
  active: 'active',
} as const;

export class PgHouseholdStore implements HouseholdStore {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  async listByInstitution(institutionId: string, lane?: string): Promise<HouseholdRecord[]> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } =
        lane === undefined
          ? await c.query<Row>(`SELECT ${COLS} FROM household WHERE institution_id = $1 ORDER BY created_at`, [
              institutionId,
            ])
          : await c.query<Row>(
              `SELECT ${COLS} FROM household WHERE institution_id = $1 AND lane = $2 ORDER BY created_at`,
              [institutionId, lane],
            );
      return rows.map(toRecord);
    });
  }

  async findById(institutionId: string, householdId: string): Promise<HouseholdRecord | null> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<Row>(`SELECT ${COLS} FROM household WHERE institution_id = $1 AND id = $2`, [
        institutionId,
        householdId,
      ]);
      return rows[0] ? toRecord(rows[0]) : null;
    });
  }

  async create(input: Omit<HouseholdRecord, 'id' | 'active' | 'version'>): Promise<HouseholdRecord> {
    return withTenantTransaction(this.pool, input.institutionId, async (c) => {
      const { rows } = await c.query<Row>(
        `INSERT INTO household (institution_id, head_name, lane, house_or_landmark, phone_e164, pledge_paise, welfare_flag)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${COLS}`,
        [
          input.institutionId,
          input.headName,
          input.lane,
          input.houseOrLandmark,
          input.phoneE164,
          input.pledgePaise,
          input.welfareFlag,
        ],
      );
      return toRecord(rows[0]);
    });
  }

  async update(
    institutionId: string,
    householdId: string,
    expectedVersion: number,
    patch: Partial<Omit<HouseholdRecord, 'id' | 'institutionId' | 'version'>>,
  ): Promise<HouseholdRecord | 'conflict' | 'not_found'> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const sets: string[] = [];
      const values: unknown[] = [institutionId, householdId, expectedVersion];
      for (const [key, column] of Object.entries(PATCH_COLUMNS)) {
        if (key in patch) {
          values.push((patch as Record<string, unknown>)[key]);
          sets.push(`${column} = $${values.length}`);
        }
      }
      sets.push('version = version + 1', 'updated_at = now()');
      const updated = await c.query<Row>(
        `UPDATE household SET ${sets.join(', ')}
         WHERE institution_id = $1 AND id = $2 AND version = $3 RETURNING ${COLS}`,
        values,
      );
      if (updated.rows[0]) return toRecord(updated.rows[0]);
      const exists = await c.query('SELECT 1 FROM household WHERE institution_id = $1 AND id = $2', [
        institutionId,
        householdId,
      ]);
      return exists.rowCount ? 'conflict' : 'not_found';
    });
  }

  async appendAudit(event: AuditRecord): Promise<void> {
    await appendAuditEvent(this.pool, event);
  }
}
