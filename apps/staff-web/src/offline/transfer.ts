/**
 * Fund transfer helpers (P2-5, ADR-0007). Restricted funds never transfer out and a transfer needs two
 * approvals from people other than its creator; the API enforces both. Transfers are online only: the API
 * has no idempotency key for them, so queueing a retry could create a duplicate.
 */
import { parseRupeesToPaise } from './rupeesToPaise.ts';
import type { Session } from './session.ts';
import { authedCall, type VoucherCallResult } from './voucher.ts';

export const FUND_OPTIONS = [
  { code: 'general', label: 'General', restricted: false },
  { code: 'property_income', label: 'Property income', restricted: false },
  { code: 'capital', label: 'Capital', restricted: true },
  { code: 'zakat', label: 'Zakat', restricted: true },
  { code: 'sadaqat', label: 'Sadaqat', restricted: true },
  { code: 'fitr', label: 'Fitr', restricted: true },
  { code: 'imdad', label: 'Imdad', restricted: true },
] as const;

export const SOURCE_FUNDS: readonly string[] = FUND_OPTIONS.filter((f) => !f.restricted).map((f) => f.code);
/** Money moves only between General and Property income (ADR-0007, SSOT F-6); restricted funds never receive it. */
export const DESTINATION_FUNDS: readonly string[] = FUND_OPTIONS.filter((f) => !f.restricted).map((f) => f.code);

export type TransferStatus = 'awaiting_approval' | 'approved' | 'rejected';

export interface TransferView {
  id: string;
  fromFundCode: string;
  toFundCode: string;
  amountPaise: number;
  reason: string;
  status: TransferStatus;
  requiredApprovals: number;
  approvedCount: number;
  businessDate: string;
}

export type TransferPayload = {
  fromFundCode: string;
  toFundCode: string;
  amountPaise: number;
  reason: string;
  businessDate: string;
};

export type TransferBuildResult =
  | { ok: true; payload: TransferPayload }
  | { ok: false; code: 'SAME_FUND' | 'RESTRICTED_FUND_TRANSFER' | 'INVALID_MONEY' | 'REASON_REQUIRED' };

export function buildTransferPayload(input: {
  fromFundCode: string;
  toFundCode: string;
  rupees: string;
  reason: string;
  businessDate: string;
}): TransferBuildResult {
  if (!SOURCE_FUNDS.includes(input.fromFundCode)) return { ok: false, code: 'RESTRICTED_FUND_TRANSFER' };
  if (!DESTINATION_FUNDS.includes(input.toFundCode)) return { ok: false, code: 'RESTRICTED_FUND_TRANSFER' };
  if (input.fromFundCode === input.toFundCode) return { ok: false, code: 'SAME_FUND' };
  const amountPaise = parseRupeesToPaise(input.rupees);
  if (!amountPaise) return { ok: false, code: 'INVALID_MONEY' };
  const reason = input.reason.trim();
  if (!reason) return { ok: false, code: 'REASON_REQUIRED' };
  return {
    ok: true,
    payload: {
      fromFundCode: input.fromFundCode,
      toFundCode: input.toFundCode,
      amountPaise,
      reason,
      businessDate: input.businessDate,
    },
  };
}

export function transferMessage(code: string): string {
  switch (code) {
    case 'RESTRICTED_FUND_TRANSFER':
      return 'Money moves only between General and Property income. Restricted funds (Zakat, Sadaqat, Fitr, Imdad, Capital) neither send nor receive it.';
    case 'SAME_FUND':
      return 'Choose two different funds.';
    case 'INVALID_MONEY':
      return 'Enter the amount in rupees, for example 500 or 500.50.';
    case 'REASON_REQUIRED':
      return 'Enter the reason for this transfer.';
    case 'NEGATIVE_BALANCE':
      return 'The source fund does not have enough money for this transfer.';
    case 'SELF_APPROVAL_FORBIDDEN':
      return 'You cannot approve or reject your own transfer. Ask two other approvers.';
    case 'ALREADY_APPROVED':
      return 'You have already decided on this transfer.';
    case 'TRANSFER_NOT_AWAITING_APPROVAL':
      return 'This transfer is no longer waiting for approval. Refresh the list.';
    case 'FORBIDDEN':
      return 'Your role cannot do this.';
    case 'SIGNED_OUT':
      return 'Sign in first. Transfers need the internet.';
    case 'NETWORK':
      return 'No connection. Transfers need the internet; try again when online.';
    default:
      return `Could not complete this step (${code}).`;
  }
}

export function transferStatusLabel(status: TransferStatus, approvedCount: number, required: number): string {
  if (status === 'awaiting_approval') return `Awaiting approval (${approvedCount} of ${required})`;
  return status === 'approved' ? 'Approved' : 'Rejected';
}

export async function createTransfer(
  baseUrl: string,
  session: Session,
  payload: TransferPayload,
  fetchImpl: typeof fetch = fetch,
): Promise<VoucherCallResult<{ transfer: TransferView }>> {
  const r = await authedCall(
    baseUrl,
    session,
    '/api/v1/transfers',
    { method: 'POST', body: JSON.stringify(payload) },
    fetchImpl,
  );
  return r.ok ? { ok: true, transfer: r.body.transfer as TransferView } : r;
}

export async function listTransfers(
  baseUrl: string,
  session: Session,
  fetchImpl: typeof fetch = fetch,
): Promise<VoucherCallResult<{ transfers: TransferView[] }>> {
  const r = await authedCall(baseUrl, session, '/api/v1/transfers', { method: 'GET' }, fetchImpl);
  return r.ok ? { ok: true, transfers: (r.body.transfers as TransferView[]) ?? [] } : r;
}

export async function decideTransfer(
  baseUrl: string,
  session: Session,
  transferId: string,
  decision: 'approved' | 'rejected',
  fetchImpl: typeof fetch = fetch,
): Promise<VoucherCallResult<{ transfer: TransferView }>> {
  const r = await authedCall(
    baseUrl,
    session,
    `/api/v1/transfers/${encodeURIComponent(transferId)}/decide`,
    { method: 'POST', body: JSON.stringify({ decision }) },
    fetchImpl,
  );
  return r.ok ? { ok: true, transfer: r.body.transfer as TransferView } : r;
}
