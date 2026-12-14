import type { Pool } from 'pg';
import { type Paise, toPaise } from '../../domain/money.ts';
import { appendAuditEvent, withTenantTransaction } from '../../db/tenantTx.ts';
import type { FundCode } from '../ledgerRepository.ts';
import type { AuditRecord } from '../memberRepository.ts';
import type {
  CashCountRecord,
  FundTransferApprovalRecord,
  FundTransferRecord,
  Phase2Store,
  WitnessSignatures,
  VoucherApprovalRecord,
  VoucherRecord,
} from '../phase2Repository.ts';

const FUND_ID = '(SELECT id FROM fund WHERE institution_id = $1 AND code = ';

interface CashCountRow {
  id: string;
  institution_id: string;
  fund_code: FundCode;
  source_kind: CashCountRecord['sourceKind'];
  total_paise: string;
  recorder_user_id: string;
  recorder_name: string;
  witness_1_name: string;
  witness_2_name: string;
  denominations: CashCountRecord['denominations'];
  business_date: string;
  ledger_entry_id: string;
  witness_signatures: WitnessSignatures | null;
}

interface VoucherRow {
  id: string;
  institution_id: string;
  fund_code: FundCode;
  amount_paise: string;
  purpose: string;
  is_welfare: boolean;
  beneficiary_name: string | null;
  bill_photo_ref: string;
  paid: boolean;
  status: VoucherRecord['status'];
  required_approvals: 1 | 2;
  version: number;
  created_by_user_id: string;
  ledger_entry_id: string | null;
  business_date: string;
}

const VOUCHER_SELECT = `SELECT v.id, v.institution_id, f.code AS fund_code, v.amount_paise, v.purpose, v.is_welfare,
  v.beneficiary_name, v.bill_photo_ref, v.paid, v.status, v.required_approvals, v.version, v.created_by_user_id,
  v.ledger_entry_id, v.business_date::text AS business_date
  FROM voucher v JOIN fund f ON f.id = v.fund_id`;

const toVoucher = (r: VoucherRow): VoucherRecord => ({
  id: r.id,
  institutionId: r.institution_id,
  fundCode: r.fund_code,
  amountPaise: toPaise(Number(r.amount_paise)),
  purpose: r.purpose,
  isWelfare: r.is_welfare,
  beneficiaryName: r.beneficiary_name,
  billPhotoRef: r.bill_photo_ref,
  paid: r.paid,
  status: r.status,
  requiredApprovals: r.required_approvals,
  version: r.version,
  createdByUserId: r.created_by_user_id,
  ledgerEntryId: r.ledger_entry_id,
  businessDate: r.business_date,
});

interface TransferRow {
  id: string;
  institution_id: string;
  from_code: FundCode;
  to_code: FundCode;
  amount_paise: string;
  reason: string;
  status: FundTransferRecord['status'];
  created_by_user_id: string;
  business_date: string;
}

const TRANSFER_SELECT = `SELECT t.id, t.institution_id, ff.code AS from_code, tf.code AS to_code, t.amount_paise, t.reason,
  t.status, t.created_by_user_id, t.business_date::text AS business_date
  FROM fund_transfer t JOIN fund ff ON ff.id = t.from_fund_id JOIN fund tf ON tf.id = t.to_fund_id`;

const toTransfer = (r: TransferRow): FundTransferRecord => ({
  id: r.id,
  institutionId: r.institution_id,
  fromFundCode: r.from_code,
  toFundCode: r.to_code,
  amountPaise: toPaise(Number(r.amount_paise)) as Paise,
  reason: r.reason,
  status: r.status,
  createdByUserId: r.created_by_user_id,
  businessDate: r.business_date,
});

interface ApprovalRow {
  id: string;
  institution_id: string;
  voucher_id?: string;
  voucher_version?: number;
  transfer_id?: string;
  approver_user_id: string;
  decision: 'approved' | 'rejected';
  reason?: string | null;
}

const toVoucherApproval = (r: ApprovalRow): VoucherApprovalRecord => ({
  id: r.id,
  institutionId: r.institution_id,
  voucherId: r.voucher_id as string,
  voucherVersion: r.voucher_version as number,
  approverUserId: r.approver_user_id,
  decision: r.decision,
  reason: r.reason ?? null,
});

const toTransferApproval = (r: ApprovalRow): FundTransferApprovalRecord => ({
  id: r.id,
  institutionId: r.institution_id,
  transferId: r.transfer_id as string,
  approverUserId: r.approver_user_id,
  decision: r.decision,
});

const VOUCHER_PATCH_COLUMNS: Record<string, string> = {
  amountPaise: 'amount_paise',
  businessDate: 'business_date',
  purpose: 'purpose',
  isWelfare: 'is_welfare',
  beneficiaryName: 'beneficiary_name',
  billPhotoRef: 'bill_photo_ref',
  paid: 'paid',
  status: 'status',
  requiredApprovals: 'required_approvals',
  version: 'version',
  ledgerEntryId: 'ledger_entry_id',
};

export class PgPhase2Store implements Phase2Store {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  async insertCashCount(input: Omit<CashCountRecord, 'id'>): Promise<CashCountRecord> {
    return withTenantTransaction(this.pool, input.institutionId, async (c) => {
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO cash_count (institution_id, fund_id, source_kind, total_paise, recorder_user_id, recorder_name,
           witness_1_name, witness_2_name, denominations, business_date, ledger_entry_id, witness_signatures)
         VALUES ($1, ${FUND_ID}$2), $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12::jsonb) RETURNING id`,
        [
          input.institutionId,
          input.fundCode,
          input.sourceKind,
          input.totalPaise,
          input.recorderUserId,
          input.recorderName,
          input.witness1Name,
          input.witness2Name,
          JSON.stringify(input.denominations),
          input.businessDate,
          input.ledgerEntryId,
          input.witnessSignatures ? JSON.stringify(input.witnessSignatures) : null,
        ],
      );
      return { ...input, id: rows[0].id };
    });
  }

  async listCashCounts(institutionId: string): Promise<CashCountRecord[]> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<CashCountRow>(
        `SELECT cc.id, cc.institution_id, f.code AS fund_code, cc.source_kind, cc.total_paise, cc.recorder_user_id,
           cc.recorder_name, cc.witness_1_name, cc.witness_2_name, cc.denominations, cc.business_date::text AS business_date,
           cc.ledger_entry_id, cc.witness_signatures
         FROM cash_count cc JOIN fund f ON f.id = cc.fund_id
         WHERE cc.institution_id = $1 ORDER BY cc.created_at DESC, cc.id`,
        [institutionId],
      );
      return rows.map((r) => ({
        id: r.id,
        institutionId: r.institution_id,
        fundCode: r.fund_code,
        sourceKind: r.source_kind,
        totalPaise: toPaise(Number(r.total_paise)),
        recorderUserId: r.recorder_user_id,
        recorderName: r.recorder_name,
        witness1Name: r.witness_1_name,
        witness2Name: r.witness_2_name,
        denominations: r.denominations,
        businessDate: r.business_date,
        ledgerEntryId: r.ledger_entry_id,
        witnessSignatures: r.witness_signatures,
      }));
    });
  }

  async insertVoucher(input: Omit<VoucherRecord, 'id' | 'version'>): Promise<VoucherRecord> {
    return withTenantTransaction(this.pool, input.institutionId, async (c) => {
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO voucher (institution_id, fund_id, amount_paise, purpose, is_welfare, beneficiary_name,
           bill_photo_ref, paid, status, required_approvals, created_by_user_id, ledger_entry_id, business_date)
         VALUES ($1, ${FUND_ID}$2), $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
        [
          input.institutionId,
          input.fundCode,
          input.amountPaise,
          input.purpose,
          input.isWelfare,
          input.beneficiaryName,
          input.billPhotoRef,
          input.paid,
          input.status,
          input.requiredApprovals,
          input.createdByUserId,
          input.ledgerEntryId,
          input.businessDate,
        ],
      );
      return { ...input, id: rows[0].id, version: 1 };
    });
  }

  async findVoucherById(institutionId: string, voucherId: string): Promise<VoucherRecord | null> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<VoucherRow>(`${VOUCHER_SELECT} WHERE v.institution_id = $1 AND v.id = $2`, [
        institutionId,
        voucherId,
      ]);
      return rows[0] ? toVoucher(rows[0]) : null;
    });
  }

  async listVouchers(institutionId: string): Promise<VoucherRecord[]> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<VoucherRow>(
        `${VOUCHER_SELECT} WHERE v.institution_id = $1 ORDER BY v.created_at, v.id`,
        [institutionId],
      );
      return rows.map(toVoucher);
    });
  }

  async updateVoucher(institutionId: string, voucherId: string, patch: Partial<VoucherRecord>): Promise<VoucherRecord> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const sets: string[] = [];
      const values: unknown[] = [institutionId, voucherId];
      for (const [key, column] of Object.entries(VOUCHER_PATCH_COLUMNS)) {
        if (key in patch) {
          values.push((patch as Record<string, unknown>)[key]);
          sets.push(`${column} = $${values.length}`);
        }
      }
      if (sets.length > 0) {
        const res = await c.query(
          `UPDATE voucher SET ${sets.join(', ')} WHERE institution_id = $1 AND id = $2`,
          values,
        );
        if (!res.rowCount) throw new Error('Voucher not found');
      }
      const { rows } = await c.query<VoucherRow>(`${VOUCHER_SELECT} WHERE v.institution_id = $1 AND v.id = $2`, [
        institutionId,
        voucherId,
      ]);
      if (!rows[0]) throw new Error('Voucher not found');
      return toVoucher(rows[0]);
    });
  }

  async findVoucherApproval(
    institutionId: string,
    voucherId: string,
    voucherVersion: number,
    approverUserId: string,
  ): Promise<VoucherApprovalRecord | null> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<ApprovalRow>(
        `SELECT id, institution_id, voucher_id, voucher_version, approver_user_id, decision, reason FROM voucher_approval
         WHERE institution_id = $1 AND voucher_id = $2 AND voucher_version = $3 AND approver_user_id = $4`,
        [institutionId, voucherId, voucherVersion, approverUserId],
      );
      return rows[0] ? toVoucherApproval(rows[0]) : null;
    });
  }

  async listVoucherApprovals(
    institutionId: string,
    voucherId: string,
    voucherVersion: number,
  ): Promise<VoucherApprovalRecord[]> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<ApprovalRow>(
        `SELECT id, institution_id, voucher_id, voucher_version, approver_user_id, decision, reason FROM voucher_approval
         WHERE institution_id = $1 AND voucher_id = $2 AND voucher_version = $3 ORDER BY created_at, id`,
        [institutionId, voucherId, voucherVersion],
      );
      return rows.map(toVoucherApproval);
    });
  }

  async insertVoucherApproval(input: Omit<VoucherApprovalRecord, 'id'>): Promise<VoucherApprovalRecord> {
    return withTenantTransaction(this.pool, input.institutionId, async (c) => {
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO voucher_approval (institution_id, voucher_id, voucher_version, approver_user_id, decision, reason)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [
          input.institutionId,
          input.voucherId,
          input.voucherVersion,
          input.approverUserId,
          input.decision,
          input.reason,
        ],
      );
      return { ...input, id: rows[0].id };
    });
  }

  async insertTransfer(input: Omit<FundTransferRecord, 'id'>): Promise<FundTransferRecord> {
    return withTenantTransaction(this.pool, input.institutionId, async (c) => {
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO fund_transfer (institution_id, from_fund_id, to_fund_id, amount_paise, reason, status,
           created_by_user_id, business_date)
         VALUES ($1, ${FUND_ID}$2), ${FUND_ID}$3), $4, $5, $6, $7, $8) RETURNING id`,
        [
          input.institutionId,
          input.fromFundCode,
          input.toFundCode,
          input.amountPaise,
          input.reason,
          input.status,
          input.createdByUserId,
          input.businessDate,
        ],
      );
      return { ...input, id: rows[0].id };
    });
  }

  async listTransfers(institutionId: string): Promise<FundTransferRecord[]> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<TransferRow>(
        `${TRANSFER_SELECT} WHERE t.institution_id = $1 ORDER BY t.created_at, t.id`,
        [institutionId],
      );
      return rows.map(toTransfer);
    });
  }

  async findTransferById(institutionId: string, transferId: string): Promise<FundTransferRecord | null> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<TransferRow>(`${TRANSFER_SELECT} WHERE t.institution_id = $1 AND t.id = $2`, [
        institutionId,
        transferId,
      ]);
      return rows[0] ? toTransfer(rows[0]) : null;
    });
  }

  async updateTransfer(
    institutionId: string,
    transferId: string,
    patch: Partial<FundTransferRecord>,
  ): Promise<FundTransferRecord> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      if (patch.status !== undefined || patch.reason !== undefined) {
        const sets: string[] = [];
        const values: unknown[] = [institutionId, transferId];
        if (patch.status !== undefined) {
          values.push(patch.status);
          sets.push(`status = $${values.length}`);
        }
        if (patch.reason !== undefined) {
          values.push(patch.reason);
          sets.push(`reason = $${values.length}`);
        }
        const res = await c.query(
          `UPDATE fund_transfer SET ${sets.join(', ')} WHERE institution_id = $1 AND id = $2`,
          values,
        );
        if (!res.rowCount) throw new Error('Transfer not found');
      }
      const { rows } = await c.query<TransferRow>(`${TRANSFER_SELECT} WHERE t.institution_id = $1 AND t.id = $2`, [
        institutionId,
        transferId,
      ]);
      if (!rows[0]) throw new Error('Transfer not found');
      return toTransfer(rows[0]);
    });
  }

  async findTransferApproval(
    institutionId: string,
    transferId: string,
    approverUserId: string,
  ): Promise<FundTransferApprovalRecord | null> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<ApprovalRow>(
        `SELECT id, institution_id, transfer_id, approver_user_id, decision FROM fund_transfer_approval
         WHERE institution_id = $1 AND transfer_id = $2 AND approver_user_id = $3`,
        [institutionId, transferId, approverUserId],
      );
      return rows[0] ? toTransferApproval(rows[0]) : null;
    });
  }

  async listTransferApprovals(institutionId: string, transferId: string): Promise<FundTransferApprovalRecord[]> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<ApprovalRow>(
        `SELECT id, institution_id, transfer_id, approver_user_id, decision FROM fund_transfer_approval
         WHERE institution_id = $1 AND transfer_id = $2 ORDER BY created_at, id`,
        [institutionId, transferId],
      );
      return rows.map(toTransferApproval);
    });
  }

  async insertTransferApproval(input: Omit<FundTransferApprovalRecord, 'id'>): Promise<FundTransferApprovalRecord> {
    return withTenantTransaction(this.pool, input.institutionId, async (c) => {
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO fund_transfer_approval (institution_id, transfer_id, approver_user_id, decision)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [input.institutionId, input.transferId, input.approverUserId, input.decision],
      );
      return { ...input, id: rows[0].id };
    });
  }

  async appendAudit(event: AuditRecord): Promise<void> {
    await appendAuditEvent(this.pool, event);
  }
}
