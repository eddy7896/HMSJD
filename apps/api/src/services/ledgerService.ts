import { createHash } from 'node:crypto';
import { requiresLedgerRedaction } from '@hmsjd/permissions';
import { addPaise, type Paise, toNonNegativePaise, toPaise } from '../domain/money.ts';
import type {
  FundCode,
  FundRecord,
  LedgerEntryKind,
  LedgerEntryRecord,
  LedgerStore,
} from '../repositories/ledgerRepository.ts';
import { ServiceError } from './memberService.ts';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface FundBalanceView extends FundRecord {
  balancePaise: Paise;
}

export interface RedactedLedgerEntry {
  id: string;
  institutionId: string;
  fundId: string;
  entryKind: LedgerEntryKind;
  amountPaise: Paise;
  householdId: string | null;
  beneficiaryName: string | null;
  reason: string | null;
  reversesEntryId: string | null;
  businessDate: string;
  receivedAt: string;
  receiptNumber: string | null;
}

/**
 * Computes a deterministic SHA-256 hash of a request payload for idempotency checks.
 */
export function hashRequestPayload(payload: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(payload ?? null))
    .digest('hex');
}

/**
 * Lists all 7 funds for an institution with derived balances (ADR-0006, ADR-0007 OD-7.5).
 */
export async function listFundBalances(store: LedgerStore, institutionId: string): Promise<FundBalanceView[]> {
  const funds = await store.ensureFunds(institutionId);
  const views: FundBalanceView[] = [];
  for (const fund of funds) {
    const balancePaise = await store.getFundBalance(institutionId, fund.id);
    views.push({ ...fund, balancePaise });
  }
  return views;
}

/**
 * Sets a fund's opening balance once; cannot be edited afterwards (project_brief, ADR-0006).
 */
export async function setFundOpeningBalance(
  store: LedgerStore,
  input: {
    institutionId: string;
    actorUserId: string;
    fundCode: FundCode;
    openingBalancePaise: unknown;
  },
): Promise<FundRecord> {
  const fund = await store.findFundByCode(input.institutionId, input.fundCode);
  if (!fund) {
    throw new ServiceError('FUND_NOT_FOUND', 404, 'Fund not found');
  }
  if (fund.openingBalanceSetAt !== null) {
    throw new ServiceError('OPENING_BALANCE_ALREADY_SET', 409, 'Opening balance can only be set once');
  }

  let paise: Paise;
  try {
    paise = toNonNegativePaise(input.openingBalancePaise);
  } catch {
    throw new ServiceError('INVALID_MONEY', 400, 'openingBalancePaise must be a non-negative integer');
  }

  const updated = await store.setOpeningBalance(input.institutionId, fund.id, paise, new Date().toISOString());
  await store.appendAudit({
    institutionId: input.institutionId,
    actorUserId: input.actorUserId,
    action: 'fund.opening_balance_set',
    entityType: 'fund',
    entityId: fund.id,
    metadata: { code: fund.code, openingBalancePaise: paise },
  });

  return updated;
}

/**
 * Records a ledger entry with idempotency, integer paise validation, and non-negative balance check.
 */
export async function recordLedgerEntry(
  store: LedgerStore,
  input: {
    institutionId: string;
    actorUserId: string;
    idempotencyKey: string;
    fundCode: FundCode;
    entryKind: Extract<LedgerEntryKind, 'chanda' | 'cash_count' | 'voucher'>;
    amountPaise: unknown;
    businessDate: string;
    householdId?: string | null;
    beneficiaryName?: string | null;
    reason?: string | null;
    clientEventId?: string | null;
    recordedAtClient?: string | null;
  },
): Promise<{ statusCode: number; entry: LedgerEntryRecord }> {
  const requestHash = hashRequestPayload({
    fundCode: input.fundCode,
    entryKind: input.entryKind,
    amountPaise: input.amountPaise,
    businessDate: input.businessDate,
    householdId: input.householdId ?? null,
    beneficiaryName: input.beneficiaryName ?? null,
    reason: input.reason ?? null,
    clientEventId: input.clientEventId ?? null,
  });

  const existingKey = await store.findIdempotency(input.institutionId, input.idempotencyKey);
  if (existingKey) {
    if (existingKey.requestHash !== requestHash) {
      throw new ServiceError('IDEMPOTENCY_CONFLICT', 409, 'Idempotency-Key reused with different payload');
    }
    return { statusCode: existingKey.statusCode, entry: existingKey.responseBody as LedgerEntryRecord };
  }

  if (input.clientEventId) {
    const dup = await store.findEntryByClientEventId(input.institutionId, input.clientEventId);
    if (dup) {
      return { statusCode: 200, entry: dup };
    }
  }

  let paise: Paise;
  try {
    paise = toPaise(input.amountPaise);
  } catch {
    throw new ServiceError('INVALID_MONEY', 400, 'amountPaise must be a safe integer');
  }
  if (paise === 0) {
    throw new ServiceError('INVALID_MONEY', 400, 'amountPaise cannot be zero');
  }
  if (!DATE_RE.test(input.businessDate)) {
    throw new ServiceError('VALIDATION_FAILED', 400, 'businessDate must be YYYY-MM-DD');
  }

  const fund = await store.findFundByCode(input.institutionId, input.fundCode);
  if (!fund) {
    throw new ServiceError('FUND_NOT_FOUND', 404, 'Fund not found');
  }

  const currentBalance = await store.getFundBalance(input.institutionId, fund.id);
  const nextBalance = addPaise(currentBalance, paise);
  if (nextBalance < 0) {
    throw new ServiceError('NEGATIVE_BALANCE', 409, 'Operation would make fund balance negative');
  }

  const receiptNumber =
    input.entryKind === 'chanda' ? await store.nextReceiptNumber(input.institutionId, input.businessDate) : null;

  const entry = await store.insertLedgerEntry({
    institutionId: input.institutionId,
    fundId: fund.id,
    entryKind: input.entryKind,
    amountPaise: paise,
    householdId: input.householdId ?? null,
    beneficiaryName: input.beneficiaryName ?? null,
    reason: input.reason ?? null,
    reversesEntryId: null,
    clientEventId: input.clientEventId ?? null,
    businessDate: input.businessDate,
    recordedAtClient: input.recordedAtClient ?? null,
    receiptNumber,
    createdByUserId: input.actorUserId,
  });

  await store.appendAudit({
    institutionId: input.institutionId,
    actorUserId: input.actorUserId,
    action: 'ledger.entry_create',
    entityType: 'ledger_entry',
    entityId: entry.id,
    metadata: { fundCode: fund.code, entryKind: entry.entryKind, amountPaise: entry.amountPaise },
  });

  await store.saveIdempotency({
    institutionId: input.institutionId,
    key: input.idempotencyKey,
    requestHash,
    statusCode: 201,
    responseBody: entry,
  });

  return { statusCode: 201, entry };
}

/**
 * Reverses a ledger entry once with a required reason (ADR-0006 item 4).
 */
export async function reverseLedgerEntry(
  store: LedgerStore,
  input: {
    institutionId: string;
    actorUserId: string;
    idempotencyKey: string;
    targetEntryId: string;
    reason: string;
    businessDate: string;
  },
): Promise<{ statusCode: number; entry: LedgerEntryRecord }> {
  const reason = input.reason.trim();
  if (!reason) {
    throw new ServiceError('VALIDATION_FAILED', 400, 'Reversal reason is required');
  }
  if (!DATE_RE.test(input.businessDate)) {
    throw new ServiceError('VALIDATION_FAILED', 400, 'businessDate must be YYYY-MM-DD');
  }

  const requestHash = hashRequestPayload({
    targetEntryId: input.targetEntryId,
    reason,
    businessDate: input.businessDate,
  });
  const existingKey = await store.findIdempotency(input.institutionId, input.idempotencyKey);
  if (existingKey) {
    if (existingKey.requestHash !== requestHash) {
      throw new ServiceError('IDEMPOTENCY_CONFLICT', 409, 'Idempotency-Key reused with different payload');
    }
    return { statusCode: existingKey.statusCode, entry: existingKey.responseBody as LedgerEntryRecord };
  }

  const target = await store.findEntryById(input.institutionId, input.targetEntryId);
  if (!target) {
    throw new ServiceError('ENTRY_NOT_FOUND', 404, 'Ledger entry not found');
  }
  if (target.entryKind === 'reversal') {
    throw new ServiceError('CANNOT_REVERSE_REVERSAL', 409, 'Cannot reverse a reversal entry');
  }
  if (await store.hasReversalForEntry(input.institutionId, target.id)) {
    throw new ServiceError('ALREADY_REVERSED', 409, 'Ledger entry has already been reversed');
  }

  const reversalAmount = toPaise(-target.amountPaise);
  const currentBalance = await store.getFundBalance(input.institutionId, target.fundId);
  if (addPaise(currentBalance, reversalAmount) < 0) {
    throw new ServiceError('NEGATIVE_BALANCE', 409, 'Reversal would make fund balance negative');
  }

  const entry = await store.insertLedgerEntry({
    institutionId: input.institutionId,
    fundId: target.fundId,
    entryKind: 'reversal',
    amountPaise: reversalAmount,
    householdId: target.householdId,
    beneficiaryName: target.beneficiaryName,
    reason,
    reversesEntryId: target.id,
    clientEventId: null,
    businessDate: input.businessDate,
    recordedAtClient: null,
    receiptNumber: null,
    createdByUserId: input.actorUserId,
  });

  await store.appendAudit({
    institutionId: input.institutionId,
    actorUserId: input.actorUserId,
    action: 'ledger.entry_reverse',
    entityType: 'ledger_entry',
    entityId: entry.id,
    metadata: { reversesEntryId: target.id, amountPaise: entry.amountPaise },
  });

  await store.saveIdempotency({
    institutionId: input.institutionId,
    key: input.idempotencyKey,
    requestHash,
    statusCode: 201,
    responseBody: entry,
  });

  return { statusCode: 201, entry };
}

/**
 * Lists ledger entries, redacting payer and beneficiary identity for committee role (ADR-0003).
 */
export async function listLedgerForRole(
  store: LedgerStore,
  input: { institutionId: string; role: string; fundCode?: FundCode },
): Promise<RedactedLedgerEntry[]> {
  let fundId: string | undefined;
  if (input.fundCode) {
    const fund = await store.findFundByCode(input.institutionId, input.fundCode);
    fundId = fund?.id;
  }
  const rows = await store.listLedgerEntries(input.institutionId, fundId);
  const redact = requiresLedgerRedaction(input.role);

  return rows.map((row) => ({
    id: row.id,
    institutionId: row.institutionId,
    fundId: row.fundId,
    entryKind: row.entryKind,
    amountPaise: row.amountPaise,
    householdId: redact ? null : row.householdId,
    beneficiaryName: redact ? null : row.beneficiaryName,
    reason: row.reason,
    reversesEntryId: row.reversesEntryId,
    businessDate: row.businessDate,
    receivedAt: row.receivedAt,
    receiptNumber: row.receiptNumber,
  }));
}
