import type { Pool, PoolClient } from 'pg';
import { addPaise, type Paise, toPaise } from '../../domain/money.ts';
import { appendAuditEvent, withTenantTransaction } from '../../db/tenantTx.ts';
import {
  FUND_DEFINITIONS,
  type CorrectionDecision,
  type CorrectionKind,
  type CorrectionRequestRecord,
  type CorrectionStatus,
  type FundCode,
  type FundRecord,
  type IdempotencyRecord,
  type LedgerEntryRecord,
  type LedgerStore,
  type NewCorrectionRequest,
} from '../ledgerRepository.ts';
import type { AuditRecord } from '../memberRepository.ts';

interface FundRow {
  id: string;
  institution_id: string;
  code: FundCode;
  restricted: boolean;
  opening_balance_paise: string | null;
  opening_balance_set_at: Date | null;
}

interface EntryRow {
  id: string;
  institution_id: string;
  fund_id: string;
  entry_kind: LedgerEntryRecord['entryKind'];
  amount_paise: string;
  household_id: string | null;
  beneficiary_name: string | null;
  reason: string | null;
  reverses_entry_id: string | null;
  client_event_id: string | null;
  business_date: string;
  recorded_at_client: Date | null;
  received_at: Date;
  receipt_number: string | null;
  created_by_user_id: string;
}

const FUND_COLS = 'id, institution_id, code, restricted, opening_balance_paise, opening_balance_set_at';
const ENTRY_COLS = `id, institution_id, fund_id, entry_kind, amount_paise, household_id, beneficiary_name, reason,
  reverses_entry_id, client_event_id, business_date::text AS business_date, recorded_at_client, received_at,
  receipt_number, created_by_user_id`;

const toFund = (r: FundRow): FundRecord => ({
  id: r.id,
  institutionId: r.institution_id,
  code: r.code,
  restricted: r.restricted,
  openingBalancePaise: r.opening_balance_paise === null ? null : toPaise(Number(r.opening_balance_paise)),
  openingBalanceSetAt: r.opening_balance_set_at ? r.opening_balance_set_at.toISOString() : null,
});

const toEntry = (r: EntryRow): LedgerEntryRecord => ({
  id: r.id,
  institutionId: r.institution_id,
  fundId: r.fund_id,
  entryKind: r.entry_kind,
  amountPaise: toPaise(Number(r.amount_paise)),
  householdId: r.household_id,
  beneficiaryName: r.beneficiary_name,
  reason: r.reason,
  reversesEntryId: r.reverses_entry_id,
  clientEventId: r.client_event_id,
  businessDate: r.business_date,
  recordedAtClient: r.recorded_at_client ? r.recorded_at_client.toISOString() : null,
  receivedAt: r.received_at.toISOString(),
  receiptNumber: r.receipt_number,
  createdByUserId: r.created_by_user_id,
});

interface CorrectionRow {
  id: string;
  institution_id: string;
  kind: CorrectionKind;
  status: CorrectionStatus;
  fund_id: string | null;
  amount_paise: string | null;
  target_entry_id: string | null;
  reason: string | null;
  business_date: string | null;
  requested_by_user_id: string;
  decided_by_user_id: string | null;
  decided_at: Date | null;
  decision_reason: string | null;
  result_entry_id: string | null;
  created_at: Date;
}

const CORRECTION_COLS = `id, institution_id, kind, status, fund_id, amount_paise, target_entry_id, reason,
  business_date::text AS business_date, requested_by_user_id, decided_by_user_id, decided_at, decision_reason,
  result_entry_id, created_at`;

const toCorrection = (r: CorrectionRow): CorrectionRequestRecord => ({
  id: r.id,
  institutionId: r.institution_id,
  kind: r.kind,
  status: r.status,
  fundId: r.fund_id,
  amountPaise: r.amount_paise === null ? null : toPaise(Number(r.amount_paise)),
  targetEntryId: r.target_entry_id,
  reason: r.reason,
  businessDate: r.business_date,
  requestedByUserId: r.requested_by_user_id,
  decidedByUserId: r.decided_by_user_id,
  decidedAt: r.decided_at ? r.decided_at.toISOString() : null,
  decisionReason: r.decision_reason,
  resultEntryId: r.result_entry_id,
  createdAt: r.created_at.toISOString(),
});

async function ensureFundsIn(c: PoolClient, institutionId: string): Promise<void> {
  for (const def of FUND_DEFINITIONS) {
    await c.query(
      `INSERT INTO fund (institution_id, code, restricted) VALUES ($1, $2, $3)
       ON CONFLICT (institution_id, code) DO NOTHING`,
      [institutionId, def.code, def.restricted],
    );
  }
}

export class PgLedgerStore implements LedgerStore {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  async ensureFunds(institutionId: string): Promise<FundRecord[]> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      await ensureFundsIn(c, institutionId);
      const { rows } = await c.query<FundRow>(`SELECT ${FUND_COLS} FROM fund WHERE institution_id = $1 ORDER BY code`, [
        institutionId,
      ]);
      return rows.map(toFund);
    });
  }

  async findFundByCode(institutionId: string, code: FundCode): Promise<FundRecord | null> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      await ensureFundsIn(c, institutionId);
      const { rows } = await c.query<FundRow>(`SELECT ${FUND_COLS} FROM fund WHERE institution_id = $1 AND code = $2`, [
        institutionId,
        code,
      ]);
      return rows[0] ? toFund(rows[0]) : null;
    });
  }

  async findFundById(institutionId: string, fundId: string): Promise<FundRecord | null> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<FundRow>(`SELECT ${FUND_COLS} FROM fund WHERE institution_id = $1 AND id = $2`, [
        institutionId,
        fundId,
      ]);
      return rows[0] ? toFund(rows[0]) : null;
    });
  }

  async setOpeningBalance(
    institutionId: string,
    fundId: string,
    amountPaise: Paise,
    setAt: string,
  ): Promise<FundRecord> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<FundRow>(
        `UPDATE fund SET opening_balance_paise = $3, opening_balance_set_at = $4
         WHERE institution_id = $1 AND id = $2 RETURNING ${FUND_COLS}`,
        [institutionId, fundId, amountPaise, setAt],
      );
      if (!rows[0]) throw new Error('Fund not found');
      return toFund(rows[0]);
    });
  }

  async getFundBalance(institutionId: string, fundId: string): Promise<Paise> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<{ opening: string | null; entries: string }>(
        `SELECT (SELECT opening_balance_paise FROM fund WHERE institution_id = $1 AND id = $2) AS opening,
                COALESCE((SELECT SUM(amount_paise) FROM ledger_entry WHERE institution_id = $1 AND fund_id = $2), 0) AS entries`,
        [institutionId, fundId],
      );
      return addPaise(toPaise(Number(rows[0].opening ?? 0)), toPaise(Number(rows[0].entries)));
    });
  }

  async findEntryById(institutionId: string, entryId: string): Promise<LedgerEntryRecord | null> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<EntryRow>(
        `SELECT ${ENTRY_COLS} FROM ledger_entry WHERE institution_id = $1 AND id = $2`,
        [institutionId, entryId],
      );
      return rows[0] ? toEntry(rows[0]) : null;
    });
  }

  async findEntryByClientEventId(institutionId: string, clientEventId: string): Promise<LedgerEntryRecord | null> {
    return withTenantTransaction(this.pool, institutionId, (c) => this.entryByEvent(c, institutionId, clientEventId));
  }

  private async entryByEvent(c: PoolClient, institutionId: string, clientEventId: string) {
    const { rows } = await c.query<EntryRow>(
      `SELECT ${ENTRY_COLS} FROM ledger_entry WHERE institution_id = $1 AND client_event_id = $2`,
      [institutionId, clientEventId],
    );
    return rows[0] ? toEntry(rows[0]) : null;
  }

  async hasReversalForEntry(institutionId: string, entryId: string): Promise<boolean> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const res = await c.query('SELECT 1 FROM ledger_entry WHERE institution_id = $1 AND reverses_entry_id = $2', [
        institutionId,
        entryId,
      ]);
      return (res.rowCount ?? 0) > 0;
    });
  }

  async nextReceiptNumber(institutionId: string, businessDate: string): Promise<string> {
    const ym = businessDate.slice(0, 7).replace('-', '');
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<{ last_number: number }>(
        `INSERT INTO receipt_counter (institution_id, year_month, last_number) VALUES ($1, $2, 1)
         ON CONFLICT (institution_id, year_month) DO UPDATE SET last_number = receipt_counter.last_number + 1
         RETURNING last_number`,
        [institutionId, ym],
      );
      return `HMSJD-${ym}-${String(rows[0].last_number).padStart(4, '0')}`;
    });
  }

  async insertLedgerEntry(entry: Omit<LedgerEntryRecord, 'id' | 'receivedAt'>): Promise<LedgerEntryRecord> {
    return withTenantTransaction(this.pool, entry.institutionId, async (c) => {
      // A savepoint keeps a duplicate-key error from aborting a request-wide transaction.
      await c.query('SAVEPOINT insert_entry');
      try {
        const { rows } = await c.query<EntryRow>(
          `INSERT INTO ledger_entry (institution_id, fund_id, entry_kind, amount_paise, household_id, beneficiary_name,
             reason, reverses_entry_id, client_event_id, business_date, recorded_at_client, receipt_number, created_by_user_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING ${ENTRY_COLS}`,
          [
            entry.institutionId,
            entry.fundId,
            entry.entryKind,
            entry.amountPaise,
            entry.householdId,
            entry.beneficiaryName,
            entry.reason,
            entry.reversesEntryId,
            entry.clientEventId,
            entry.businessDate,
            entry.recordedAtClient,
            entry.receiptNumber,
            entry.createdByUserId,
          ],
        );
        await c.query('RELEASE SAVEPOINT insert_entry');
        return toEntry(rows[0]);
      } catch (error) {
        await c.query('ROLLBACK TO SAVEPOINT insert_entry');
        // The same offline event sent twice at once: keep the first, never record twice (E-SYNC).
        if ((error as { code?: string }).code === '23505' && entry.clientEventId) {
          const existing = await this.entryByEvent(c, entry.institutionId, entry.clientEventId);
          if (existing) return existing;
        }
        throw error;
      }
    });
  }

  async listLedgerEntries(institutionId: string, fundId?: string): Promise<LedgerEntryRecord[]> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = fundId
        ? await c.query<EntryRow>(
            `SELECT ${ENTRY_COLS} FROM ledger_entry WHERE institution_id = $1 AND fund_id = $2 ORDER BY received_at, id`,
            [institutionId, fundId],
          )
        : await c.query<EntryRow>(
            `SELECT ${ENTRY_COLS} FROM ledger_entry WHERE institution_id = $1 ORDER BY received_at, id`,
            [institutionId],
          );
      return rows.map(toEntry);
    });
  }

  async findIdempotency(institutionId: string, key: string): Promise<IdempotencyRecord | null> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<{ request_hash: string; status_code: number; response_body: unknown }>(
        'SELECT request_hash, status_code, response_body FROM idempotency_record WHERE institution_id = $1 AND idempotency_key = $2',
        [institutionId, key],
      );
      return rows[0]
        ? {
            institutionId,
            key,
            requestHash: rows[0].request_hash,
            statusCode: rows[0].status_code,
            responseBody: rows[0].response_body,
          }
        : null;
    });
  }

  async saveIdempotency(record: IdempotencyRecord): Promise<void> {
    await withTenantTransaction(this.pool, record.institutionId, async (c) => {
      await c.query(
        `INSERT INTO idempotency_record (institution_id, idempotency_key, request_hash, status_code, response_body)
         VALUES ($1, $2, $3, $4, $5::jsonb) ON CONFLICT (institution_id, idempotency_key) DO NOTHING`,
        [record.institutionId, record.key, record.requestHash, record.statusCode, JSON.stringify(record.responseBody)],
      );
    });
  }

  async appendAudit(event: AuditRecord): Promise<void> {
    await appendAuditEvent(this.pool, event);
  }

  async insertCorrectionRequest(input: NewCorrectionRequest): Promise<CorrectionRequestRecord> {
    return withTenantTransaction(this.pool, input.institutionId, async (c) => {
      const { rows } = await c.query<CorrectionRow>(
        `INSERT INTO correction_request (institution_id, kind, fund_id, amount_paise, target_entry_id, reason,
           business_date, requested_by_user_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${CORRECTION_COLS}`,
        [
          input.institutionId,
          input.kind,
          input.fundId,
          input.amountPaise,
          input.targetEntryId,
          input.reason,
          input.businessDate,
          input.requestedByUserId,
        ],
      );
      return toCorrection(rows[0]);
    });
  }

  async findCorrectionRequest(institutionId: string, id: string): Promise<CorrectionRequestRecord | null> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<CorrectionRow>(
        `SELECT ${CORRECTION_COLS} FROM correction_request WHERE institution_id = $1 AND id = $2`,
        [institutionId, id],
      );
      return rows[0] ? toCorrection(rows[0]) : null;
    });
  }

  async findPendingCorrection(
    institutionId: string,
    kind: CorrectionKind,
    target: { fundId?: string; entryId?: string },
  ): Promise<CorrectionRequestRecord | null> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<CorrectionRow>(
        kind === 'opening_balance'
          ? `SELECT ${CORRECTION_COLS} FROM correction_request
             WHERE institution_id = $1 AND kind = $2 AND status = 'pending' AND fund_id = $3`
          : `SELECT ${CORRECTION_COLS} FROM correction_request
             WHERE institution_id = $1 AND kind = $2 AND status = 'pending' AND target_entry_id = $3`,
        [institutionId, kind, kind === 'opening_balance' ? target.fundId : target.entryId],
      );
      return rows[0] ? toCorrection(rows[0]) : null;
    });
  }

  async listCorrectionRequests(institutionId: string, status?: CorrectionStatus): Promise<CorrectionRequestRecord[]> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = status
        ? await c.query<CorrectionRow>(
            `SELECT ${CORRECTION_COLS} FROM correction_request WHERE institution_id = $1 AND status = $2
             ORDER BY created_at, id`,
            [institutionId, status],
          )
        : await c.query<CorrectionRow>(
            `SELECT ${CORRECTION_COLS} FROM correction_request WHERE institution_id = $1 ORDER BY created_at, id`,
            [institutionId],
          );
      return rows.map(toCorrection);
    });
  }

  async decideCorrectionRequest(
    institutionId: string,
    id: string,
    decision: CorrectionDecision,
  ): Promise<CorrectionRequestRecord | null> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<CorrectionRow>(
        `UPDATE correction_request
         SET status = $3, decided_by_user_id = $4, decided_at = $5, decision_reason = $6, result_entry_id = $7
         WHERE institution_id = $1 AND id = $2 AND status = 'pending' RETURNING ${CORRECTION_COLS}`,
        [
          institutionId,
          id,
          decision.status,
          decision.decidedByUserId,
          decision.decidedAt,
          decision.decisionReason,
          decision.resultEntryId,
        ],
      );
      return rows[0] ? toCorrection(rows[0]) : null;
    });
  }
}
