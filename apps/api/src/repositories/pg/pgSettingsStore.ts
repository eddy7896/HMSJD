import type { Pool } from 'pg';
import { toPaise } from '../../domain/money.ts';
import { appendAuditEvent, withTenantTransaction } from '../../db/tenantTx.ts';
import type { AuditRecord } from '../memberRepository.ts';
import { defaultSettings, type InstitutionSettings, type SettingsStore } from '../settingsRepository.ts';

interface Row {
  institution_id: string;
  hijri_adjust_days: number;
  voucher_threshold_paise: string;
}

const toSettings = (r: Row): InstitutionSettings => ({
  institutionId: r.institution_id,
  hijriAdjustDays: r.hijri_adjust_days as -1 | 0 | 1,
  voucherThresholdPaise: toPaise(Number(r.voucher_threshold_paise)),
});

export class PgSettingsStore implements SettingsStore {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  async get(institutionId: string): Promise<InstitutionSettings> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<Row>(
        'SELECT institution_id, hijri_adjust_days, voucher_threshold_paise FROM institution_setting WHERE institution_id = $1',
        [institutionId],
      );
      return rows[0] ? toSettings(rows[0]) : defaultSettings(institutionId);
    });
  }

  async save(
    institutionId: string,
    actorUserId: string,
    patch: Partial<Pick<InstitutionSettings, 'hijriAdjustDays' | 'voucherThresholdPaise'>>,
  ): Promise<InstitutionSettings> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const current = await this.get(institutionId);
      const next = { ...current, ...patch };
      const { rows } = await c.query<Row>(
        `INSERT INTO institution_setting (institution_id, hijri_adjust_days, voucher_threshold_paise, updated_by_user_id)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (institution_id) DO UPDATE
           SET hijri_adjust_days = EXCLUDED.hijri_adjust_days,
               voucher_threshold_paise = EXCLUDED.voucher_threshold_paise,
               updated_by_user_id = EXCLUDED.updated_by_user_id, updated_at = now()
         RETURNING institution_id, hijri_adjust_days, voucher_threshold_paise`,
        [institutionId, next.hijriAdjustDays, next.voucherThresholdPaise, actorUserId],
      );
      return toSettings(rows[0]);
    });
  }

  async appendAudit(event: AuditRecord): Promise<void> {
    await appendAuditEvent(this.pool, event);
  }
}
