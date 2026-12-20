/**
 * Funds, ledger and corrections (SSOT F-4, F-9, F-10). The API decides every rule; this file prepares input,
 * hides buttons a role can never use, and words the server's answers. All of it needs the internet.
 */
import { hasRight } from '@hmsjd/permissions';
import { parseRupeesToPaise } from './rupeesToPaise.ts';
import type { Session } from './session.ts';
import { authedCall, type VoucherCallResult } from './voucher.ts';

export interface FundView {
  id: string;
  code: string;
  restricted: boolean;
  openingBalancePaise: number | null;
  openingBalanceSetAt: string | null;
  balancePaise: number;
}

export interface LedgerRow {
  id: string;
  fundId: string;
  entryKind: string;
  amountPaise: number;
  beneficiaryName: string | null;
  reason: string | null;
  reversesEntryId: string | null;
  businessDate: string;
  receiptNumber: string | null;
}

export interface CorrectionView {
  id: string;
  kind: 'reversal' | 'opening_balance';
  status: 'pending' | 'approved' | 'rejected';
  fundId: string | null;
  amountPaise: number | null;
  targetEntryId: string | null;
  reason: string | null;
  requestedByUserId: string;
  decisionReason: string | null;
}

/** Entry kinds whose reversal waits for the president or a vice president (F-4). Mirrors the API; the API decides. */
const NEEDS_PRESIDENT = ['cash_count', 'voucher', 'transfer_in', 'transfer_out'];

const KIND_LABELS: Record<string, [string, string]> = {
  chanda: ['Chanda', 'چندہ'],
  cash_count: ['Cash count', 'نقد گنتی'],
  voucher: ['Voucher', 'واؤچر'],
  transfer_in: ['Transfer in', 'فنڈ منتقلی (وصول)'],
  transfer_out: ['Transfer out', 'فنڈ منتقلی (ادا)'],
  reversal: ['Reversal', 'الٹ'],
};

/** A readable name for a ledger entry kind; an unknown kind is shown as it came. */
export function entryKindLabel(kind: string, locale: 'en' | 'ur' = 'en'): string {
  const pair = KIND_LABELS[kind];
  return pair ? pair[locale === 'ur' ? 1 : 0] : kind;
}

export function reversalNeedsPresident(entryKind: string): boolean {
  return NEEDS_PRESIDENT.includes(entryKind);
}

/** An entry can be reversed once, and a reversal itself never. */
export function canProposeReversal(row: LedgerRow, all: readonly LedgerRow[], role: string | undefined): boolean {
  return (
    hasRight(role ?? '', 'record_money_create_vouchers') &&
    row.entryKind !== 'reversal' &&
    !all.some((e) => e.reversesEntryId === row.id)
  );
}

export function canProposeOpening(
  fund: FundView,
  pending: readonly CorrectionView[],
  role: string | undefined,
): boolean {
  return (
    hasRight(role ?? '', 'record_money_create_vouchers') &&
    fund.openingBalanceSetAt === null &&
    !pending.some((c) => c.kind === 'opening_balance' && c.fundId === fund.id)
  );
}

export function canApproveCorrections(role: string | undefined): boolean {
  return hasRight(role ?? '', 'approve_corrections');
}

/** Rupees to paise; zero is allowed here because a fund can open with nothing in it. */
export function parseOpeningRupees(raw: string): number | null {
  if (/^0+(?:\.0{1,2})?$/.test(raw.trim())) return 0;
  return parseRupeesToPaise(raw);
}

export function correctionMessage(code: string): string {
  switch (code) {
    case 'CORRECTION_ALREADY_PENDING':
      return 'This is already waiting for the president or a vice president.';
    case 'CORRECTION_ALREADY_DECIDED':
      return 'This was already decided. Refresh the list.';
    case 'OWN_REQUEST':
      return 'Nobody approves their own correction.';
    case 'OPENING_BALANCE_ALREADY_SET':
      return 'The opening balance of this fund is already set and cannot change.';
    case 'ALREADY_REVERSED':
      return 'This entry was already reversed.';
    case 'NEGATIVE_BALANCE':
      return 'This would make the fund balance negative, so it was refused.';
    case 'INVALID_MONEY':
      return 'Enter an amount in rupees.';
    case 'VALIDATION_FAILED':
      return 'Enter a reason and a date.';
    case 'FORBIDDEN':
      return 'Your role cannot do this.';
    case 'NETWORK':
      return 'No connection. Corrections need the internet; try again when online.';
    default:
      return `Could not complete this step (${code}).`;
  }
}

export async function listFunds(
  baseUrl: string,
  session: Session,
  fetchImpl: typeof fetch = fetch,
): Promise<VoucherCallResult<{ funds: FundView[] }>> {
  const r = await authedCall(baseUrl, session, '/api/v1/funds', { method: 'GET' }, fetchImpl);
  return r.ok ? { ok: true, funds: (r.body.funds as FundView[]) ?? [] } : r;
}

export async function listLedger(
  baseUrl: string,
  session: Session,
  fundCode?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<VoucherCallResult<{ entries: LedgerRow[] }>> {
  const q = fundCode ? `?fundCode=${encodeURIComponent(fundCode)}` : '';
  const r = await authedCall(baseUrl, session, `/api/v1/ledger${q}`, { method: 'GET' }, fetchImpl);
  return r.ok ? { ok: true, entries: (r.body.entries as LedgerRow[]) ?? [] } : r;
}

export async function listCorrections(
  baseUrl: string,
  session: Session,
  status?: 'pending' | 'approved' | 'rejected',
  fetchImpl: typeof fetch = fetch,
): Promise<VoucherCallResult<{ corrections: CorrectionView[] }>> {
  const q = status ? `?status=${status}` : '';
  const r = await authedCall(baseUrl, session, `/api/v1/ledger/corrections${q}`, { method: 'GET' }, fetchImpl);
  return r.ok ? { ok: true, corrections: (r.body.corrections as CorrectionView[]) ?? [] } : r;
}

/** Proposes an opening balance; it counts only after the president approves (F-10). */
export async function proposeOpeningBalance(
  baseUrl: string,
  session: Session,
  fundCode: string,
  rupees: string,
  fetchImpl: typeof fetch = fetch,
): Promise<VoucherCallResult<{ correction: CorrectionView }>> {
  const paise = parseOpeningRupees(rupees);
  if (paise === null) return { ok: false, reason: 'INVALID_MONEY' };
  const r = await authedCall(
    baseUrl,
    session,
    `/api/v1/funds/${encodeURIComponent(fundCode)}/opening-balance`,
    { method: 'POST', body: JSON.stringify({ openingBalancePaise: paise }) },
    fetchImpl,
  );
  return r.ok ? { ok: true, correction: r.body.request as CorrectionView } : r;
}

/**
 * Reverses an entry. A chanda reversal posts at once ("done"); a cash count, voucher or transfer is only
 * proposed ("waiting") and the president decides (F-4). A new key per tap: the reason is part of the request.
 */
export async function reverseEntry(
  baseUrl: string,
  session: Session,
  entryId: string,
  reason: string,
  businessDate: string,
  fetchImpl: typeof fetch = fetch,
  newKey: () => string = () => crypto.randomUUID(),
): Promise<VoucherCallResult<{ outcome: 'done' | 'waiting'; correction?: CorrectionView }>> {
  if (!reason.trim()) return { ok: false, reason: 'VALIDATION_FAILED' };
  const r = await authedCall(
    baseUrl,
    session,
    `/api/v1/ledger/entries/${encodeURIComponent(entryId)}/reverse`,
    {
      method: 'POST',
      headers: { 'Idempotency-Key': `reverse-${newKey()}` },
      body: JSON.stringify({ reason: reason.trim(), businessDate }),
    },
    fetchImpl,
  );
  if (!r.ok) return r;
  return r.body.request
    ? { ok: true, outcome: 'waiting', correction: r.body.request as CorrectionView }
    : { ok: true, outcome: 'done' };
}

export async function decideCorrection(
  baseUrl: string,
  session: Session,
  correctionId: string,
  decision: 'approved' | 'rejected',
  reason: string | undefined,
  fetchImpl: typeof fetch = fetch,
): Promise<VoucherCallResult<{ correction: CorrectionView }>> {
  const r = await authedCall(
    baseUrl,
    session,
    `/api/v1/ledger/corrections/${encodeURIComponent(correctionId)}/decision`,
    { method: 'POST', body: JSON.stringify({ decision, ...(reason?.trim() ? { reason: reason.trim() } : {}) }) },
    fetchImpl,
  );
  return r.ok ? { ok: true, correction: r.body.correction as CorrectionView } : r;
}

const FUND_LABELS: Record<string, string> = {
  general: 'General',
  property_income: 'Property income',
  capital: 'Capital',
  zakat: 'Zakat',
  sadaqat: 'Sadaqat',
  fitr: 'Fitr',
  imdad: 'Imdad',
  welfare: 'Welfare funds (combined)',
};

/** The name a person reads for a fund code; an unknown code is shown as is unless a fallback is given. */
export function fundLabel(code: string, fallback?: string): string {
  return FUND_LABELS[code] ?? fallback ?? code;
}
