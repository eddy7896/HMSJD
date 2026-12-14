import { randomUUID } from 'node:crypto';
import type { Paise } from '../domain/money.ts';
import type { FundCode } from './ledgerRepository.ts';
import type { AuditRecord } from './memberRepository.ts';

export interface DenominationLine {
  denominationPaise: Paise;
  count: number;
}

/** One on-screen signature: strokes of [x, y] points, each 0 to 1000. */
export type SignatureStrokes = Array<Array<[number, number]>>;
export interface WitnessSignatures {
  witness1: SignatureStrokes | null;
  witness2: SignatureStrokes | null;
}

export interface CashCountRecord {
  id: string;
  institutionId: string;
  fundCode: FundCode;
  sourceKind: 'jummah' | 'golak';
  totalPaise: Paise;
  recorderUserId: string;
  recorderName: string;
  witness1Name: string;
  witness2Name: string;
  denominations: DenominationLine[];
  businessDate: string;
  ledgerEntryId: string;
  witnessSignatures: WitnessSignatures | null;
}

export type VoucherStatus = 'awaiting_approval' | 'approved' | 'rejected' | 'rejected_paid_flagged';

export interface VoucherRecord {
  id: string;
  institutionId: string;
  fundCode: FundCode;
  amountPaise: Paise;
  purpose: string;
  isWelfare: boolean;
  beneficiaryName: string | null;
  billPhotoRef: string;
  paid: boolean;
  status: VoucherStatus;
  requiredApprovals: 1 | 2;
  version: number;
  createdByUserId: string;
  ledgerEntryId: string | null;
  businessDate: string;
}

export interface VoucherApprovalRecord {
  id: string;
  institutionId: string;
  voucherId: string;
  voucherVersion: number;
  approverUserId: string;
  decision: 'approved' | 'rejected';
  reason: string | null;
}

export interface FundTransferRecord {
  id: string;
  institutionId: string;
  fromFundCode: FundCode;
  toFundCode: FundCode;
  amountPaise: Paise;
  reason: string;
  status: 'awaiting_approval' | 'approved' | 'rejected';
  createdByUserId: string;
  businessDate: string;
}

export interface FundTransferApprovalRecord {
  id: string;
  institutionId: string;
  transferId: string;
  approverUserId: string;
  decision: 'approved' | 'rejected';
}

export interface Phase2Store {
  insertCashCount(input: Omit<CashCountRecord, 'id'>): Promise<CashCountRecord>;
  listCashCounts(institutionId: string): Promise<CashCountRecord[]>;
  insertVoucher(input: Omit<VoucherRecord, 'id' | 'version'>): Promise<VoucherRecord>;
  findVoucherById(institutionId: string, voucherId: string): Promise<VoucherRecord | null>;
  listVouchers(institutionId: string): Promise<VoucherRecord[]>;
  updateVoucher(institutionId: string, voucherId: string, patch: Partial<VoucherRecord>): Promise<VoucherRecord>;
  findVoucherApproval(
    institutionId: string,
    voucherId: string,
    voucherVersion: number,
    approverUserId: string,
  ): Promise<VoucherApprovalRecord | null>;
  listVoucherApprovals(
    institutionId: string,
    voucherId: string,
    voucherVersion: number,
  ): Promise<VoucherApprovalRecord[]>;
  insertVoucherApproval(input: Omit<VoucherApprovalRecord, 'id'>): Promise<VoucherApprovalRecord>;
  insertTransfer(input: Omit<FundTransferRecord, 'id'>): Promise<FundTransferRecord>;
  listTransfers(institutionId: string): Promise<FundTransferRecord[]>;
  findTransferById(institutionId: string, transferId: string): Promise<FundTransferRecord | null>;
  updateTransfer(
    institutionId: string,
    transferId: string,
    patch: Partial<FundTransferRecord>,
  ): Promise<FundTransferRecord>;
  findTransferApproval(
    institutionId: string,
    transferId: string,
    approverUserId: string,
  ): Promise<FundTransferApprovalRecord | null>;
  listTransferApprovals(institutionId: string, transferId: string): Promise<FundTransferApprovalRecord[]>;
  insertTransferApproval(input: Omit<FundTransferApprovalRecord, 'id'>): Promise<FundTransferApprovalRecord>;
  appendAudit(event: AuditRecord): Promise<void>;
}

/**
 * In-memory Phase2Store for isolated unit and route tests.
 */
export class InMemoryPhase2Store implements Phase2Store {
  readonly cashCounts: CashCountRecord[] = [];
  readonly vouchers = new Map<string, VoucherRecord>();
  readonly voucherApprovals: VoucherApprovalRecord[] = [];
  readonly transfers = new Map<string, FundTransferRecord>();
  readonly transferApprovals: FundTransferApprovalRecord[] = [];
  readonly audits: AuditRecord[] = [];

  async insertCashCount(input: Omit<CashCountRecord, 'id'>): Promise<CashCountRecord> {
    const rec: CashCountRecord = { ...input, id: randomUUID() };
    this.cashCounts.push(rec);
    return { ...rec };
  }

  async listCashCounts(institutionId: string): Promise<CashCountRecord[]> {
    return this.cashCounts
      .filter((c) => c.institutionId === institutionId)
      .map((c) => ({ ...c }))
      .reverse();
  }

  async insertVoucher(input: Omit<VoucherRecord, 'id' | 'version'>): Promise<VoucherRecord> {
    const rec: VoucherRecord = { ...input, id: randomUUID(), version: 1 };
    this.vouchers.set(rec.id, rec);
    return { ...rec };
  }

  async findVoucherById(institutionId: string, voucherId: string): Promise<VoucherRecord | null> {
    const v = this.vouchers.get(voucherId);
    return v && v.institutionId === institutionId ? { ...v } : null;
  }

  async listVouchers(institutionId: string): Promise<VoucherRecord[]> {
    return [...this.vouchers.values()].filter((v) => v.institutionId === institutionId).map((v) => ({ ...v }));
  }

  async updateVoucher(institutionId: string, voucherId: string, patch: Partial<VoucherRecord>): Promise<VoucherRecord> {
    const v = this.vouchers.get(voucherId);
    if (!v || v.institutionId !== institutionId) {
      throw new Error('Voucher not found');
    }
    const updated = { ...v, ...patch };
    this.vouchers.set(voucherId, updated);
    return { ...updated };
  }

  async findVoucherApproval(
    institutionId: string,
    voucherId: string,
    voucherVersion: number,
    approverUserId: string,
  ): Promise<VoucherApprovalRecord | null> {
    const found = this.voucherApprovals.find(
      (a) =>
        a.institutionId === institutionId &&
        a.voucherId === voucherId &&
        a.voucherVersion === voucherVersion &&
        a.approverUserId === approverUserId,
    );
    return found ? { ...found } : null;
  }

  async listVoucherApprovals(
    institutionId: string,
    voucherId: string,
    voucherVersion: number,
  ): Promise<VoucherApprovalRecord[]> {
    return this.voucherApprovals
      .filter(
        (a) => a.institutionId === institutionId && a.voucherId === voucherId && a.voucherVersion === voucherVersion,
      )
      .map((a) => ({ ...a }));
  }

  async insertVoucherApproval(input: Omit<VoucherApprovalRecord, 'id'>): Promise<VoucherApprovalRecord> {
    const rec: VoucherApprovalRecord = { ...input, id: randomUUID() };
    this.voucherApprovals.push(rec);
    return { ...rec };
  }

  async insertTransfer(input: Omit<FundTransferRecord, 'id'>): Promise<FundTransferRecord> {
    const rec: FundTransferRecord = { ...input, id: randomUUID() };
    this.transfers.set(rec.id, rec);
    return { ...rec };
  }

  async listTransfers(institutionId: string): Promise<FundTransferRecord[]> {
    return [...this.transfers.values()].filter((t) => t.institutionId === institutionId).map((t) => ({ ...t }));
  }

  async findTransferById(institutionId: string, transferId: string): Promise<FundTransferRecord | null> {
    const t = this.transfers.get(transferId);
    return t && t.institutionId === institutionId ? { ...t } : null;
  }

  async updateTransfer(
    institutionId: string,
    transferId: string,
    patch: Partial<FundTransferRecord>,
  ): Promise<FundTransferRecord> {
    const t = this.transfers.get(transferId);
    if (!t || t.institutionId !== institutionId) {
      throw new Error('Transfer not found');
    }
    const updated = { ...t, ...patch };
    this.transfers.set(transferId, updated);
    return { ...updated };
  }

  async findTransferApproval(
    institutionId: string,
    transferId: string,
    approverUserId: string,
  ): Promise<FundTransferApprovalRecord | null> {
    const found = this.transferApprovals.find(
      (a) => a.institutionId === institutionId && a.transferId === transferId && a.approverUserId === approverUserId,
    );
    return found ? { ...found } : null;
  }

  async listTransferApprovals(institutionId: string, transferId: string): Promise<FundTransferApprovalRecord[]> {
    return this.transferApprovals
      .filter((a) => a.institutionId === institutionId && a.transferId === transferId)
      .map((a) => ({ ...a }));
  }

  async insertTransferApproval(input: Omit<FundTransferApprovalRecord, 'id'>): Promise<FundTransferApprovalRecord> {
    const rec: FundTransferApprovalRecord = { ...input, id: randomUUID() };
    this.transferApprovals.push(rec);
    return { ...rec };
  }

  async appendAudit(event: AuditRecord): Promise<void> {
    this.audits.push(event);
  }
}
