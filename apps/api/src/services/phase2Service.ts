import { hasRight } from '@hmsjd/permissions';
import { addPaise, type Paise, toNonNegativePaise, toPaise } from '../domain/money.ts';
import type { FundCode, LedgerStore } from '../repositories/ledgerRepository.ts';
import type {
  CashCountRecord,
  DenominationLine,
  FundTransferRecord,
  Phase2Store,
  SignatureStrokes,
  VoucherRecord,
  WitnessSignatures,
} from '../repositories/phase2Repository.ts';
import { DEFAULT_VOUCHER_THRESHOLD_PAISE } from '../repositories/settingsRepository.ts';
import { recordLedgerEntry, reverseLedgerEntry } from './ledgerService.ts';
import { ServiceError } from './memberService.ts';

export const WELFARE_PURPOSES = [
  'medical',
  'ration',
  'education',
  'marriage_support',
  'utility_relief',
  'emergency',
] as const;

export interface TransferView {
  id: string;
  fromFundCode: FundCode;
  toFundCode: FundCode;
  amountPaise: Paise;
  reason: string;
  status: FundTransferRecord['status'];
  requiredApprovals: 2;
  approvedCount: number;
  businessDate: string;
}

export interface RedactedVoucherView {
  id: string;
  institutionId: string;
  fundCode: FundCode;
  amountPaise: Paise;
  purpose: string;
  isWelfare: boolean;
  beneficiaryName: string | null;
  billPhotoRef: string | null;
  paid: boolean;
  status: VoucherRecord['status'];
  requiredApprovals: 1 | 2;
  version: number;
  businessDate: string;
}

const MAX_SIGNATURE_STROKES = 40;
const MAX_STROKE_POINTS = 400;
const MAX_SIGNATURES_JSON_CHARS = 40_000;

function parseStrokes(value: unknown): SignatureStrokes | null {
  if (value === null || value === undefined) return null;
  if (!Array.isArray(value) || value.length > MAX_SIGNATURE_STROKES) {
    throw new ServiceError('INVALID_SIGNATURE', 400, 'Signature is not valid');
  }
  const strokes: SignatureStrokes = [];
  for (const stroke of value) {
    if (!Array.isArray(stroke) || stroke.length === 0 || stroke.length > MAX_STROKE_POINTS) {
      throw new ServiceError('INVALID_SIGNATURE', 400, 'Signature is not valid');
    }
    const points: Array<[number, number]> = [];
    for (const point of stroke) {
      if (
        !Array.isArray(point) ||
        point.length !== 2 ||
        typeof point[0] !== 'number' ||
        typeof point[1] !== 'number' ||
        !Number.isFinite(point[0]) ||
        !Number.isFinite(point[1]) ||
        point[0] < 0 ||
        point[0] > 1000 ||
        point[1] < 0 ||
        point[1] > 1000
      ) {
        throw new ServiceError('INVALID_SIGNATURE', 400, 'Signature is not valid');
      }
      points.push([Math.round(point[0]), Math.round(point[1])]);
    }
    strokes.push(points);
  }
  return strokes.length > 0 ? strokes : null;
}

/** On-screen witness signatures (SSOT C-2): strokes only, kept small, never an image. */
function parseWitnessSignatures(value: unknown): WitnessSignatures | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object') {
    throw new ServiceError('INVALID_SIGNATURE', 400, 'Signature is not valid');
  }
  const raw = value as { witness1?: unknown; witness2?: unknown };
  const parsed: WitnessSignatures = { witness1: parseStrokes(raw.witness1), witness2: parseStrokes(raw.witness2) };
  if (!parsed.witness1 && !parsed.witness2) return null;
  if (JSON.stringify(parsed).length > MAX_SIGNATURES_JSON_CHARS) {
    throw new ServiceError('INVALID_SIGNATURE', 400, 'Signature is too large');
  }
  return parsed;
}

/**
 * Records a Jummah or golak cash count with derived total and 3 distinct people (ADR-0007 item 6).
 */
export async function recordCashCount(
  phase2Store: Phase2Store,
  ledgerStore: LedgerStore,
  input: {
    institutionId: string;
    actorUserId: string;
    idempotencyKey: string;
    fundCode: FundCode;
    sourceKind: 'jummah' | 'golak';
    recorderName: string;
    witness1Name: string;
    witness2Name: string;
    denominations: Array<{ denominationPaise: unknown; count: unknown }>;
    businessDate: string;
    witnessSignatures?: unknown;
  },
): Promise<CashCountRecord> {
  if (input.sourceKind !== 'jummah' && input.sourceKind !== 'golak') {
    throw new ServiceError('VALIDATION_FAILED', 400, 'sourceKind must be jummah or golak');
  }
  const recorder = input.recorderName.trim();
  const w1 = input.witness1Name.trim();
  const w2 = input.witness2Name.trim();
  if (!recorder || !w1 || !w2) {
    throw new ServiceError('WITNESSES_REQUIRED', 400, 'Recorder and two witnesses are required');
  }
  const normalized = new Set([recorder.toLowerCase(), w1.toLowerCase(), w2.toLowerCase()]);
  if (normalized.size !== 3) {
    throw new ServiceError('WITNESSES_NOT_DISTINCT', 400, 'Recorder and two witnesses must be three different people');
  }

  const witnessSignatures = parseWitnessSignatures(input.witnessSignatures);

  if (!Array.isArray(input.denominations) || input.denominations.length === 0) {
    throw new ServiceError('VALIDATION_FAILED', 400, 'At least one denomination line is required');
  }

  const lines: DenominationLine[] = [];
  let total = toPaise(0);
  for (const line of input.denominations) {
    let denom: Paise;
    try {
      denom = toNonNegativePaise(line.denominationPaise);
    } catch {
      throw new ServiceError('INVALID_MONEY', 400, 'denominationPaise must be a non-negative integer');
    }
    if (denom <= 0 || typeof line.count !== 'number' || !Number.isInteger(line.count) || line.count < 0) {
      throw new ServiceError(
        'VALIDATION_FAILED',
        400,
        'Each denomination requires a positive integer value and count >= 0',
      );
    }
    lines.push({ denominationPaise: denom, count: line.count });
    total = addPaise(total, toPaise(denom * line.count));
  }

  if (total <= 0) {
    throw new ServiceError('INVALID_MONEY', 400, 'Total cash count must be positive');
  }

  const { entry } = await recordLedgerEntry(ledgerStore, {
    institutionId: input.institutionId,
    actorUserId: input.actorUserId,
    idempotencyKey: input.idempotencyKey,
    fundCode: input.fundCode,
    entryKind: 'cash_count',
    amountPaise: total,
    businessDate: input.businessDate,
    reason: `${input.sourceKind} cash count`,
  });

  const cashCount = await phase2Store.insertCashCount({
    institutionId: input.institutionId,
    fundCode: input.fundCode,
    sourceKind: input.sourceKind,
    totalPaise: total,
    recorderUserId: input.actorUserId,
    recorderName: recorder,
    witness1Name: w1,
    witness2Name: w2,
    denominations: lines,
    businessDate: input.businessDate,
    ledgerEntryId: entry.id,
    witnessSignatures,
  });

  await phase2Store.appendAudit({
    institutionId: input.institutionId,
    actorUserId: input.actorUserId,
    action: 'cash_count.record',
    entityType: 'cash_count',
    entityId: cashCount.id,
    metadata: { totalPaise: total, sourceKind: input.sourceKind },
  });

  return cashCount;
}

/**
 * Creates a voucher with mandatory bill photo and threshold-based approval requirement (ADR-0007).
 */
export async function createVoucher(
  phase2Store: Phase2Store,
  ledgerStore: LedgerStore,
  input: {
    institutionId: string;
    actorUserId: string;
    idempotencyKey: string;
    fundCode: FundCode;
    amountPaise: unknown;
    purpose: string;
    isWelfare?: boolean;
    beneficiaryName?: string | null;
    billPhotoRef: string;
    paid?: boolean;
    businessDate: string;
    /** The mosque's approval threshold; vouchers above it need two approvals (SSOT V-3). */
    thresholdPaise?: Paise;
  },
): Promise<VoucherRecord> {
  let amountPaise: Paise;
  try {
    amountPaise = toNonNegativePaise(input.amountPaise);
  } catch {
    throw new ServiceError('INVALID_MONEY', 400, 'amountPaise must be a positive integer');
  }
  if (amountPaise <= 0) {
    throw new ServiceError('INVALID_MONEY', 400, 'amountPaise must be positive');
  }

  const billPhotoRef = input.billPhotoRef.trim();
  if (!billPhotoRef) {
    throw new ServiceError('BILL_PHOTO_REQUIRED', 400, 'Bill photo is required');
  }

  const isWelfare = Boolean(input.isWelfare);
  const purpose = input.purpose.trim();
  if (!purpose) {
    throw new ServiceError('VALIDATION_FAILED', 400, 'Purpose is required');
  }
  if (isWelfare && !(WELFARE_PURPOSES as readonly string[]).includes(purpose)) {
    throw new ServiceError('INVALID_WELFARE_PURPOSE', 400, 'Welfare voucher purpose must come from the fixed list');
  }

  const paid = Boolean(input.paid);
  let ledgerEntryId: string | null = null;
  if (paid) {
    const { entry } = await recordLedgerEntry(ledgerStore, {
      institutionId: input.institutionId,
      actorUserId: input.actorUserId,
      idempotencyKey: `${input.idempotencyKey}:voucher-paid`,
      fundCode: input.fundCode,
      entryKind: 'voucher',
      amountPaise: toPaise(-amountPaise),
      businessDate: input.businessDate,
      beneficiaryName: input.beneficiaryName ?? null,
      reason: purpose,
    });
    ledgerEntryId = entry.id;
  }

  const requiredApprovals: 1 | 2 = amountPaise > (input.thresholdPaise ?? DEFAULT_VOUCHER_THRESHOLD_PAISE) ? 2 : 1;
  const voucher = await phase2Store.insertVoucher({
    institutionId: input.institutionId,
    fundCode: input.fundCode,
    amountPaise,
    purpose,
    isWelfare,
    beneficiaryName: input.beneficiaryName?.trim() || null,
    billPhotoRef,
    paid,
    status: 'awaiting_approval',
    requiredApprovals,
    createdByUserId: input.actorUserId,
    ledgerEntryId,
    businessDate: input.businessDate,
  });

  await phase2Store.appendAudit({
    institutionId: input.institutionId,
    actorUserId: input.actorUserId,
    action: 'voucher.create',
    entityType: 'voucher',
    entityId: voucher.id,
    metadata: { fundCode: input.fundCode, amountPaise, paid, requiredApprovals },
  });

  return voucher;
}

function redactVoucher(v: VoucherRecord, canSeeBeneficiary: boolean): RedactedVoucherView {
  return {
    id: v.id,
    institutionId: v.institutionId,
    fundCode: v.fundCode,
    amountPaise: v.amountPaise,
    purpose: v.purpose,
    isWelfare: v.isWelfare,
    beneficiaryName: canSeeBeneficiary ? v.beneficiaryName : null,
    billPhotoRef: canSeeBeneficiary ? v.billPhotoRef : null,
    paid: v.paid,
    status: v.status,
    requiredApprovals: v.requiredApprovals,
    version: v.version,
    businessDate: v.businessDate,
  };
}

/**
 * Lists vouchers with beneficiaryName and billPhotoRef redacted for roles without beneficiary access (ADR-0003).
 */
export async function listVouchersForRole(
  phase2Store: Phase2Store,
  input: { institutionId: string; role: string },
): Promise<RedactedVoucherView[]> {
  const canSeeBeneficiary = hasRight(input.role, 'read_beneficiary_names');
  const rows = await phase2Store.listVouchers(input.institutionId);
  return rows.map((v) => redactVoucher(v, canSeeBeneficiary));
}

export interface VoucherDetailView {
  voucher: RedactedVoucherView;
  /** Decisions on the current version only: changing a voucher cancels earlier approvals (SSOT V-7). */
  approvals: Array<{ approverUserId: string; decision: 'approved' | 'rejected'; reason: string | null }>;
  approvedCount: number;
}

/** One voucher with who decided on it, redacted by role like the list (ADR-0003). */
export async function getVoucherDetail(
  phase2Store: Phase2Store,
  input: { institutionId: string; voucherId: string; role: string },
): Promise<VoucherDetailView> {
  const voucher = await phase2Store.findVoucherById(input.institutionId, input.voucherId);
  if (!voucher) {
    throw new ServiceError('VOUCHER_NOT_FOUND', 404, 'Voucher not found');
  }
  const approvals = await phase2Store.listVoucherApprovals(input.institutionId, voucher.id, voucher.version);
  return {
    voucher: redactVoucher(voucher, hasRight(input.role, 'read_beneficiary_names')),
    approvals: approvals.map((a) => ({ approverUserId: a.approverUserId, decision: a.decision, reason: a.reason })),
    approvedCount: approvals.filter((a) => a.decision === 'approved').length,
  };
}

/**
 * Changes an unpaid voucher that is waiting or was rejected. The version goes up, so every earlier
 * approval stops counting (SSOT V-7), and the approvals needed are worked out again from the threshold.
 * A paid voucher cannot be edited: its money has already left, so it is corrected by a reversal.
 */
export async function reviseVoucher(
  phase2Store: Phase2Store,
  input: {
    institutionId: string;
    actorUserId: string;
    voucherId: string;
    thresholdPaise: Paise;
    changes: {
      fundCode?: FundCode;
      amountPaise?: unknown;
      purpose?: string;
      isWelfare?: boolean;
      beneficiaryName?: string | null;
      billPhotoRef?: string;
      businessDate?: string;
    };
  },
): Promise<VoucherRecord> {
  const voucher = await phase2Store.findVoucherById(input.institutionId, input.voucherId);
  if (!voucher) {
    throw new ServiceError('VOUCHER_NOT_FOUND', 404, 'Voucher not found');
  }
  if (voucher.paid || (voucher.status !== 'awaiting_approval' && voucher.status !== 'rejected')) {
    throw new ServiceError(
      'VOUCHER_NOT_EDITABLE',
      409,
      'Only an unpaid voucher that is waiting or rejected can be changed',
    );
  }
  const c = input.changes;
  const patch: Partial<VoucherRecord> = {};
  let amountPaise = voucher.amountPaise;
  if (c.amountPaise !== undefined) {
    try {
      amountPaise = toNonNegativePaise(c.amountPaise);
    } catch {
      throw new ServiceError('INVALID_MONEY', 400, 'amountPaise must be a positive integer');
    }
    if (amountPaise <= 0) {
      throw new ServiceError('INVALID_MONEY', 400, 'amountPaise must be positive');
    }
    patch.amountPaise = amountPaise;
  }
  if (c.fundCode !== undefined) patch.fundCode = c.fundCode;
  if (c.purpose !== undefined) {
    const purpose = c.purpose.trim();
    if (!purpose) throw new ServiceError('VALIDATION_FAILED', 400, 'Purpose is required');
    patch.purpose = purpose;
  }
  if (c.isWelfare !== undefined) patch.isWelfare = Boolean(c.isWelfare);
  if (c.beneficiaryName !== undefined) patch.beneficiaryName = c.beneficiaryName?.trim() || null;
  if (c.billPhotoRef !== undefined) {
    const ref = c.billPhotoRef.trim();
    if (!ref) throw new ServiceError('BILL_PHOTO_REQUIRED', 400, 'Bill photo is required');
    patch.billPhotoRef = ref;
  }
  if (c.businessDate !== undefined) patch.businessDate = c.businessDate;
  if (Object.keys(patch).length === 0) {
    throw new ServiceError('VALIDATION_FAILED', 400, 'Nothing to change');
  }
  const isWelfare = patch.isWelfare ?? voucher.isWelfare;
  const purpose = patch.purpose ?? voucher.purpose;
  if (isWelfare && !(WELFARE_PURPOSES as readonly string[]).includes(purpose)) {
    throw new ServiceError('INVALID_WELFARE_PURPOSE', 400, 'Welfare voucher purpose must come from the fixed list');
  }

  patch.requiredApprovals = amountPaise > input.thresholdPaise ? 2 : 1;
  patch.version = voucher.version + 1;
  patch.status = 'awaiting_approval';
  const updated = await phase2Store.updateVoucher(input.institutionId, voucher.id, patch);

  await phase2Store.appendAudit({
    institutionId: input.institutionId,
    actorUserId: input.actorUserId,
    action: 'voucher.revise',
    entityType: 'voucher',
    entityId: voucher.id,
    metadata: {
      fromVersion: voucher.version,
      toVersion: updated.version,
      requiredApprovals: updated.requiredApprovals,
    },
  });
  return updated;
}

/**
 * Records that the money of a rejected, already paid voucher came back (SSOT V-6): the ledger entry is
 * reversed once and the flag is cleared.
 */
export async function recordVoucherMoneyReturned(
  phase2Store: Phase2Store,
  ledgerStore: LedgerStore,
  input: {
    institutionId: string;
    actorUserId: string;
    voucherId: string;
    idempotencyKey: string;
    businessDate: string;
  },
): Promise<VoucherRecord> {
  const voucher = await phase2Store.findVoucherById(input.institutionId, input.voucherId);
  if (!voucher) {
    throw new ServiceError('VOUCHER_NOT_FOUND', 404, 'Voucher not found');
  }
  if (voucher.status !== 'rejected_paid_flagged' || !voucher.ledgerEntryId) {
    throw new ServiceError('VOUCHER_NOT_FLAGGED', 409, 'Only a rejected voucher that was paid can have money returned');
  }
  await reverseLedgerEntry(ledgerStore, {
    institutionId: input.institutionId,
    actorUserId: input.actorUserId,
    idempotencyKey: input.idempotencyKey,
    targetEntryId: voucher.ledgerEntryId,
    reason: `Money returned for rejected voucher ${voucher.id}`,
    businessDate: input.businessDate,
  });
  const updated = await phase2Store.updateVoucher(input.institutionId, voucher.id, { status: 'rejected' });
  await phase2Store.appendAudit({
    institutionId: input.institutionId,
    actorUserId: input.actorUserId,
    action: 'voucher.money_returned',
    entityType: 'voucher',
    entityId: voucher.id,
    metadata: { ledgerEntryId: voucher.ledgerEntryId },
  });
  return updated;
}

/** Cash count history, newest first (SSOT C-1, C-2). */
export async function listCashCountsForInstitution(
  phase2Store: Phase2Store,
  input: { institutionId: string },
): Promise<CashCountRecord[]> {
  return phase2Store.listCashCounts(input.institutionId);
}

/**
 * Approves or rejects a voucher, blocking self-approval and repeated approvals (ADR-0007).
 */
export async function decideVoucher(
  phase2Store: Phase2Store,
  ledgerStore: LedgerStore,
  input: {
    institutionId: string;
    actorUserId: string;
    voucherId: string;
    decision: 'approved' | 'rejected';
    reason?: string;
  },
): Promise<VoucherRecord> {
  const voucher = await phase2Store.findVoucherById(input.institutionId, input.voucherId);
  if (!voucher) {
    throw new ServiceError('VOUCHER_NOT_FOUND', 404, 'Voucher not found');
  }
  if (voucher.status !== 'awaiting_approval') {
    throw new ServiceError('VOUCHER_NOT_AWAITING_APPROVAL', 409, 'Voucher is no longer awaiting approval');
  }
  if (voucher.createdByUserId === input.actorUserId) {
    throw new ServiceError('SELF_APPROVAL_FORBIDDEN', 403, 'Nobody may approve or reject their own voucher');
  }

  const existing = await phase2Store.findVoucherApproval(
    input.institutionId,
    voucher.id,
    voucher.version,
    input.actorUserId,
  );
  if (existing) {
    throw new ServiceError('ALREADY_APPROVED', 409, 'Actor has already decided on this voucher version');
  }

  await phase2Store.insertVoucherApproval({
    institutionId: input.institutionId,
    voucherId: voucher.id,
    voucherVersion: voucher.version,
    approverUserId: input.actorUserId,
    decision: input.decision,
    reason: input.reason?.trim() || null,
  });

  let updated = voucher;
  if (input.decision === 'rejected') {
    const nextStatus = voucher.paid ? 'rejected_paid_flagged' : 'rejected';
    updated = await phase2Store.updateVoucher(input.institutionId, voucher.id, { status: nextStatus });
  } else {
    const approvals = await phase2Store.listVoucherApprovals(input.institutionId, voucher.id, voucher.version);
    const approvedCount = approvals.filter((a) => a.decision === 'approved').length;
    if (approvedCount >= voucher.requiredApprovals) {
      let ledgerEntryId = voucher.ledgerEntryId;
      if (!voucher.paid) {
        const { entry } = await recordLedgerEntry(ledgerStore, {
          institutionId: input.institutionId,
          actorUserId: input.actorUserId,
          idempotencyKey: `voucher-approve:${voucher.id}:v${voucher.version}`,
          fundCode: voucher.fundCode,
          entryKind: 'voucher',
          amountPaise: toPaise(-voucher.amountPaise),
          businessDate: voucher.businessDate,
          beneficiaryName: voucher.beneficiaryName,
          reason: voucher.purpose,
        });
        ledgerEntryId = entry.id;
      }
      updated = await phase2Store.updateVoucher(input.institutionId, voucher.id, {
        status: 'approved',
        paid: true,
        ledgerEntryId,
      });
    }
  }

  await phase2Store.appendAudit({
    institutionId: input.institutionId,
    actorUserId: input.actorUserId,
    action: `voucher.${input.decision}`,
    entityType: 'voucher',
    entityId: voucher.id,
    metadata: { status: updated.status },
  });

  return updated;
}

/**
 * Initiates a fund transfer between unrestricted funds; restricted funds never transfer out (ADR-0007).
 */
export async function createFundTransfer(
  phase2Store: Phase2Store,
  ledgerStore: LedgerStore,
  input: {
    institutionId: string;
    actorUserId: string;
    fromFundCode: FundCode;
    toFundCode: FundCode;
    amountPaise: unknown;
    reason: string;
    businessDate: string;
  },
): Promise<FundTransferRecord> {
  if (input.fromFundCode === input.toFundCode) {
    throw new ServiceError('VALIDATION_FAILED', 400, 'Source and destination funds must differ');
  }
  const fromFund = await ledgerStore.findFundByCode(input.institutionId, input.fromFundCode);
  const toFund = await ledgerStore.findFundByCode(input.institutionId, input.toFundCode);
  if (!fromFund || !toFund) {
    throw new ServiceError('FUND_NOT_FOUND', 404, 'Fund not found');
  }
  if (fromFund.restricted) {
    throw new ServiceError('RESTRICTED_FUND_TRANSFER', 403, 'Restricted funds cannot transfer money out');
  }
  // Only General and Property income move money, and only to each other (ADR-0007 decision 1, SSOT F-6).
  if (toFund.restricted) {
    throw new ServiceError('RESTRICTED_FUND_TRANSFER', 403, 'Money can only move between General and Property income');
  }

  let amountPaise: Paise;
  try {
    amountPaise = toNonNegativePaise(input.amountPaise);
  } catch {
    throw new ServiceError('INVALID_MONEY', 400, 'amountPaise must be a positive integer');
  }
  if (amountPaise <= 0) {
    throw new ServiceError('INVALID_MONEY', 400, 'amountPaise must be positive');
  }

  const reason = input.reason.trim();
  if (!reason) {
    throw new ServiceError('VALIDATION_FAILED', 400, 'Transfer reason is required');
  }

  const transfer = await phase2Store.insertTransfer({
    institutionId: input.institutionId,
    fromFundCode: input.fromFundCode,
    toFundCode: input.toFundCode,
    amountPaise,
    reason,
    status: 'awaiting_approval',
    createdByUserId: input.actorUserId,
    businessDate: input.businessDate,
  });

  await phase2Store.appendAudit({
    institutionId: input.institutionId,
    actorUserId: input.actorUserId,
    action: 'transfer.create',
    entityType: 'fund_transfer',
    entityId: transfer.id,
    metadata: { fromFundCode: input.fromFundCode, toFundCode: input.toFundCode, amountPaise },
  });

  return transfer;
}

/**
 * Approves or rejects a fund transfer; requires 2 approvals from non-creators (ADR-0007 item 3).
 */
export async function decideFundTransfer(
  phase2Store: Phase2Store,
  ledgerStore: LedgerStore,
  input: {
    institutionId: string;
    actorUserId: string;
    transferId: string;
    decision: 'approved' | 'rejected';
  },
): Promise<FundTransferRecord> {
  const transfer = await phase2Store.findTransferById(input.institutionId, input.transferId);
  if (!transfer) {
    throw new ServiceError('TRANSFER_NOT_FOUND', 404, 'Transfer not found');
  }
  if (transfer.status !== 'awaiting_approval') {
    throw new ServiceError('TRANSFER_NOT_AWAITING_APPROVAL', 409, 'Transfer is no longer awaiting approval');
  }
  if (transfer.createdByUserId === input.actorUserId) {
    throw new ServiceError('SELF_APPROVAL_FORBIDDEN', 403, 'Creator cannot approve their own transfer');
  }

  const existing = await phase2Store.findTransferApproval(input.institutionId, transfer.id, input.actorUserId);
  if (existing) {
    throw new ServiceError('ALREADY_APPROVED', 409, 'Actor has already decided on this transfer');
  }

  await phase2Store.insertTransferApproval({
    institutionId: input.institutionId,
    transferId: transfer.id,
    approverUserId: input.actorUserId,
    decision: input.decision,
  });

  let updated = transfer;
  if (input.decision === 'rejected') {
    updated = await phase2Store.updateTransfer(input.institutionId, transfer.id, { status: 'rejected' });
  } else {
    const approvals = await phase2Store.listTransferApprovals(input.institutionId, transfer.id);
    if (approvals.filter((a) => a.decision === 'approved').length >= 2) {
      const fromFund = await ledgerStore.findFundByCode(input.institutionId, transfer.fromFundCode);
      const toFund = await ledgerStore.findFundByCode(input.institutionId, transfer.toFundCode);
      if (!fromFund || !toFund) {
        throw new ServiceError('FUND_NOT_FOUND', 404, 'Fund not found');
      }
      const currentBalance = await ledgerStore.getFundBalance(input.institutionId, fromFund.id);
      if (currentBalance < transfer.amountPaise) {
        throw new ServiceError('NEGATIVE_BALANCE', 409, 'Insufficient balance in source fund');
      }
      await ledgerStore.insertLedgerEntry({
        institutionId: input.institutionId,
        fundId: fromFund.id,
        entryKind: 'transfer_out',
        amountPaise: toPaise(-transfer.amountPaise),
        householdId: null,
        beneficiaryName: null,
        reason: transfer.reason,
        reversesEntryId: null,
        clientEventId: null,
        businessDate: transfer.businessDate,
        recordedAtClient: null,
        receiptNumber: null,
        createdByUserId: input.actorUserId,
      });
      await ledgerStore.insertLedgerEntry({
        institutionId: input.institutionId,
        fundId: toFund.id,
        entryKind: 'transfer_in',
        amountPaise: transfer.amountPaise,
        householdId: null,
        beneficiaryName: null,
        reason: transfer.reason,
        reversesEntryId: null,
        clientEventId: null,
        businessDate: transfer.businessDate,
        recordedAtClient: null,
        receiptNumber: null,
        createdByUserId: input.actorUserId,
      });
      updated = await phase2Store.updateTransfer(input.institutionId, transfer.id, { status: 'approved' });
    }
  }

  await phase2Store.appendAudit({
    institutionId: input.institutionId,
    actorUserId: input.actorUserId,
    action: `transfer.${input.decision}`,
    entityType: 'fund_transfer',
    entityId: transfer.id,
    metadata: { status: updated.status },
  });

  return updated;
}

/**
 * Lists this mosque's fund transfers with approval progress; the creator is never exposed.
 */
export async function listTransfersForInstitution(
  phase2Store: Phase2Store,
  input: { institutionId: string },
): Promise<TransferView[]> {
  const rows = await phase2Store.listTransfers(input.institutionId);
  const views: TransferView[] = [];
  for (const t of rows) {
    const approvals = await phase2Store.listTransferApprovals(input.institutionId, t.id);
    views.push({
      id: t.id,
      fromFundCode: t.fromFundCode,
      toFundCode: t.toFundCode,
      amountPaise: t.amountPaise,
      reason: t.reason,
      status: t.status,
      requiredApprovals: 2,
      approvedCount: approvals.filter((a) => a.decision === 'approved').length,
      businessDate: t.businessDate,
    });
  }
  return views;
}
