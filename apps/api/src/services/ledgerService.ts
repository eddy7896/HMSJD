import { createHash } from 'node:crypto';
import { requiresLedgerRedaction } from '@hmsjd/permissions';
import { addPaise, type Paise, toNonNegativePaise, toPaise } from '../domain/money.ts';
import type {
  CorrectionRequestRecord,
  CorrectionStatus,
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
 * The treasurer proposes a fund's opening balance. It counts in no balance until the president approves it
 * (SSOT F-10); once approved it is set once and never edited (F-9, ADR-0006).
 */
export async function proposeOpeningBalance(
  store: LedgerStore,
  input: {
    institutionId: string;
    actorUserId: string;
    fundCode: FundCode;
    openingBalancePaise: unknown;
  },
): Promise<CorrectionRequestRecord> {
  const fund = await store.findFundByCode(input.institutionId, input.fundCode);
  if (!fund) {
    throw new ServiceError('FUND_NOT_FOUND', 404, 'Fund not found');
  }
  if (fund.openingBalanceSetAt !== null) {
    throw new ServiceError('OPENING_BALANCE_ALREADY_SET', 409, 'Opening balance can only be set once');
  }
  if (await store.findPendingCorrection(input.institutionId, 'opening_balance', { fundId: fund.id })) {
    throw new ServiceError('CORRECTION_ALREADY_PENDING', 409, 'An opening balance for this fund awaits approval');
  }

  let paise: Paise;
  try {
    paise = toNonNegativePaise(input.openingBalancePaise);
  } catch {
    throw new ServiceError('INVALID_MONEY', 400, 'openingBalancePaise must be a non-negative integer');
  }

  const request = await store.insertCorrectionRequest({
    institutionId: input.institutionId,
    kind: 'opening_balance',
    fundId: fund.id,
    amountPaise: paise,
    targetEntryId: null,
    reason: null,
    businessDate: null,
    requestedByUserId: input.actorUserId,
  });
  await store.appendAudit({
    institutionId: input.institutionId,
    actorUserId: input.actorUserId,
    action: 'fund.opening_balance_proposed',
    entityType: 'correction_request',
    entityId: request.id,
    metadata: { code: fund.code, openingBalancePaise: paise },
  });
  return request;
}

/** Entries whose reversal needs the president (SSOT F-4): cash counts, vouchers and both legs of a transfer. */
const APPROVAL_NEEDED_KINDS: readonly LedgerEntryKind[] = ['cash_count', 'voucher', 'transfer_in', 'transfer_out'];

export function reversalNeedsApproval(kind: LedgerEntryKind): boolean {
  return APPROVAL_NEEDED_KINDS.includes(kind);
}

/**
 * The treasurer's correction route. A chanda entry is reversed at once; a cash count, voucher or transfer
 * is only proposed and waits for the president (SSOT F-4).
 */
export async function requestOrReverseLedgerEntry(
  store: LedgerStore,
  input: {
    institutionId: string;
    actorUserId: string;
    idempotencyKey: string;
    targetEntryId: string;
    reason: string;
    businessDate: string;
  },
): Promise<
  | { kind: 'entry'; statusCode: number; entry: LedgerEntryRecord }
  | { kind: 'request'; statusCode: number; request: CorrectionRequestRecord }
> {
  const target = await store.findEntryById(input.institutionId, input.targetEntryId);
  if (!target || !reversalNeedsApproval(target.entryKind)) {
    const direct = await reverseLedgerEntry(store, input);
    return { kind: 'entry', ...direct };
  }

  const reason = input.reason.trim();
  if (!reason) throw new ServiceError('VALIDATION_FAILED', 400, 'Reversal reason is required');
  if (!DATE_RE.test(input.businessDate)) {
    throw new ServiceError('VALIDATION_FAILED', 400, 'businessDate must be YYYY-MM-DD');
  }
  const requestHash = hashRequestPayload({ targetEntryId: target.id, reason, businessDate: input.businessDate });
  const existingKey = await store.findIdempotency(input.institutionId, input.idempotencyKey);
  if (existingKey) {
    if (existingKey.requestHash !== requestHash) {
      throw new ServiceError('IDEMPOTENCY_CONFLICT', 409, 'Idempotency-Key reused with different payload');
    }
    return {
      kind: 'request',
      statusCode: existingKey.statusCode,
      request: existingKey.responseBody as CorrectionRequestRecord,
    };
  }
  if (target.entryKind === 'reversal') {
    throw new ServiceError('CANNOT_REVERSE_REVERSAL', 409, 'Cannot reverse a reversal entry');
  }
  if (await store.hasReversalForEntry(input.institutionId, target.id)) {
    throw new ServiceError('ALREADY_REVERSED', 409, 'Ledger entry has already been reversed');
  }
  if (await store.findPendingCorrection(input.institutionId, 'reversal', { entryId: target.id })) {
    throw new ServiceError('CORRECTION_ALREADY_PENDING', 409, 'A reversal of this entry awaits approval');
  }

  const request = await store.insertCorrectionRequest({
    institutionId: input.institutionId,
    kind: 'reversal',
    fundId: target.fundId,
    amountPaise: null,
    targetEntryId: target.id,
    reason,
    businessDate: input.businessDate,
    requestedByUserId: input.actorUserId,
  });
  await store.appendAudit({
    institutionId: input.institutionId,
    actorUserId: input.actorUserId,
    action: 'ledger.reversal_proposed',
    entityType: 'correction_request',
    entityId: request.id,
    metadata: { targetEntryId: target.id, entryKind: target.entryKind, amountPaise: target.amountPaise },
  });
  await store.saveIdempotency({
    institutionId: input.institutionId,
    key: input.idempotencyKey,
    requestHash,
    statusCode: 202,
    responseBody: request,
  });
  return { kind: 'request', statusCode: 202, request };
}

export async function listCorrectionRequests(
  store: LedgerStore,
  institutionId: string,
  status?: CorrectionStatus,
): Promise<CorrectionRequestRecord[]> {
  return store.listCorrectionRequests(institutionId, status);
}

/**
 * The president approves or rejects a proposed correction (SSOT F-4, F-10). Never one's own request.
 * Approval applies it: sets the opening balance, or posts the reversal exactly once.
 */
export async function decideCorrection(
  store: LedgerStore,
  input: {
    institutionId: string;
    actorUserId: string;
    requestId: string;
    decision: unknown;
    reason?: unknown;
  },
): Promise<CorrectionRequestRecord> {
  if (input.decision !== 'approved' && input.decision !== 'rejected') {
    throw new ServiceError('VALIDATION_FAILED', 400, 'decision must be approved or rejected');
  }
  const decision = input.decision;
  const reason = typeof input.reason === 'string' && input.reason.trim() ? input.reason.trim().slice(0, 500) : null;
  const request = await store.findCorrectionRequest(input.institutionId, input.requestId);
  if (!request) throw new ServiceError('CORRECTION_NOT_FOUND', 404, 'Correction request not found');
  if (request.status !== 'pending') {
    throw new ServiceError('CORRECTION_ALREADY_DECIDED', 409, 'This request has already been decided');
  }
  if (request.requestedByUserId === input.actorUserId) {
    throw new ServiceError('OWN_REQUEST', 403, 'Nobody approves their own correction');
  }

  let resultEntryId: string | null = null;
  if (decision === 'approved') {
    if (request.kind === 'opening_balance') {
      const fund = request.fundId ? await store.findFundById(input.institutionId, request.fundId) : null;
      if (!fund || request.amountPaise === null) throw new ServiceError('FUND_NOT_FOUND', 404, 'Fund not found');
      if (fund.openingBalanceSetAt !== null) {
        throw new ServiceError('OPENING_BALANCE_ALREADY_SET', 409, 'Opening balance can only be set once');
      }
      await store.setOpeningBalance(input.institutionId, fund.id, request.amountPaise, new Date().toISOString());
      await store.appendAudit({
        institutionId: input.institutionId,
        actorUserId: input.actorUserId,
        action: 'fund.opening_balance_set',
        entityType: 'fund',
        entityId: fund.id,
        metadata: { code: fund.code, openingBalancePaise: request.amountPaise, requestId: request.id },
      });
    } else {
      // The key is fixed per request, so a retry returns the same reversal and never posts a second one.
      const done = await reverseLedgerEntry(store, {
        institutionId: input.institutionId,
        actorUserId: request.requestedByUserId,
        idempotencyKey: `correction-${request.id}`,
        targetEntryId: request.targetEntryId ?? '',
        reason: request.reason ?? '',
        businessDate: request.businessDate ?? '',
      });
      resultEntryId = done.entry.id;
    }
  }

  const decided = await store.decideCorrectionRequest(input.institutionId, request.id, {
    status: decision,
    decidedByUserId: input.actorUserId,
    decidedAt: new Date().toISOString(),
    decisionReason: reason,
    resultEntryId,
  });
  if (!decided) throw new ServiceError('CORRECTION_ALREADY_DECIDED', 409, 'This request has already been decided');
  await store.appendAudit({
    institutionId: input.institutionId,
    actorUserId: input.actorUserId,
    action: decision === 'approved' ? 'correction.approved' : 'correction.rejected',
    entityType: 'correction_request',
    entityId: request.id,
    metadata: { kind: request.kind, resultEntryId },
  });
  return decided;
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
