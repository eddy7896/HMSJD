import type { Pool } from 'pg';
import { appendAuditEvent, withTenantTransaction } from '../../db/tenantTx.ts';
import type { AuditRecord } from '../memberRepository.ts';
import type { PublicFundTotal, PublishedReportSnapshot, ReportStore } from '../reportRepository.ts';

interface Row {
  id: string;
  institution_id: string;
  institution_name: string;
  year_month: string;
  revision: number;
  totals: PublicFundTotal[];
  published_by_user_id: string;
  published_at: Date;
}

const SELECT = `SELECT r.id, r.institution_id, i.name AS institution_name, r.year_month, r.revision, r.totals,
  r.published_by_user_id, r.published_at
  FROM published_report r JOIN institution i ON i.id = r.institution_id`;

const toSnapshot = (r: Row): PublishedReportSnapshot => ({
  id: r.id,
  institutionId: r.institution_id,
  institutionName: r.institution_name,
  yearMonth: r.year_month,
  revision: r.revision,
  funds: r.totals,
  publishedByUserId: r.published_by_user_id,
  publishedAt: r.published_at.toISOString(),
});

export class PgReportStore implements ReportStore {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  async listSnapshots(institutionId: string, yearMonth: string): Promise<PublishedReportSnapshot[]> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<Row>(
        `${SELECT} WHERE r.institution_id = $1 AND r.year_month = $2 ORDER BY r.revision`,
        [institutionId, yearMonth],
      );
      return rows.map(toSnapshot);
    });
  }

  async insertSnapshot(input: Omit<PublishedReportSnapshot, 'id' | 'publishedAt'>): Promise<PublishedReportSnapshot> {
    return withTenantTransaction(this.pool, input.institutionId, async (c) => {
      const inserted = await c.query<{ id: string }>(
        `INSERT INTO published_report (institution_id, year_month, revision, totals, published_by_user_id)
         VALUES ($1, $2, $3, $4::jsonb, $5) RETURNING id`,
        [input.institutionId, input.yearMonth, input.revision, JSON.stringify(input.funds), input.publishedByUserId],
      );
      const { rows } = await c.query<Row>(`${SELECT} WHERE r.id = $1`, [inserted.rows[0].id]);
      return toSnapshot(rows[0]);
    });
  }

  async appendAudit(event: AuditRecord): Promise<void> {
    await appendAuditEvent(this.pool, event);
  }
}
