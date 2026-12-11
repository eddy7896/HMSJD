/**
 * Voucher entry and approval helpers (P2-4, SSOT V-1..V-3, ADR-0007). Approval rules are enforced by the
 * API; this file only prepares input, hides buttons a role can never use, and words the server's answers.
 */
import { hasRight } from '@hmsjd/permissions';
import { parseRupeesToPaise } from './rupeesToPaise.ts';
import type { Session } from './session.ts';

/** Must match the API's fixed welfare list. */
export const WELFARE_PURPOSES = [
  'medical',
  'ration',
  'education',
  'marriage_support',
  'utility_relief',
  'emergency',
] as const;

export type VoucherStatus = 'awaiting_approval' | 'approved' | 'rejected' | 'rejected_paid_flagged';

export interface VoucherView {
  id: string;
  fundCode: string;
  amountPaise: number;
  purpose: string;
  isWelfare: boolean;
  beneficiaryName: string | null;
  billPhotoRef?: string | null;
  paid: boolean;
  status: VoucherStatus;
  requiredApprovals: 1 | 2;
  businessDate: string;
}

export interface VoucherInput {
  fundCode: string;
  rupees: string;
  purpose: string;
  isWelfare: boolean;
  beneficiaryName: string;
  billPhotoRef: string;
  /** Id of a photo held in the phone's photo vault; the sender uploads it and fills in the reference. */
  billPhotoLocalId?: string;
  paid: boolean;
  businessDate: string;
}

export type VoucherPayload = {
  fundCode: string;
  amountPaise: number;
  purpose: string;
  isWelfare: boolean;
  beneficiaryName: string | null;
  billPhotoRef: string;
  billPhotoLocalId?: string;
  paid: boolean;
  businessDate: string;
};

export type VoucherBuildResult =
  | { ok: true; payload: VoucherPayload }
  | { ok: false; code: 'INVALID_MONEY' | 'PURPOSE_REQUIRED' | 'BILL_PHOTO_REQUIRED' | 'INVALID_WELFARE_PURPOSE' };

export function buildVoucherPayload(input: VoucherInput): VoucherBuildResult {
  const amountPaise = parseRupeesToPaise(input.rupees);
  if (!amountPaise) return { ok: false, code: 'INVALID_MONEY' };
  const purpose = input.purpose.trim();
  if (!purpose) return { ok: false, code: 'PURPOSE_REQUIRED' };
  if (input.isWelfare && !(WELFARE_PURPOSES as readonly string[]).includes(purpose)) {
    return { ok: false, code: 'INVALID_WELFARE_PURPOSE' };
  }
  const billPhotoRef = input.billPhotoRef.trim();
  const billPhotoLocalId = input.billPhotoLocalId?.trim() || undefined;
  if (!billPhotoRef && !billPhotoLocalId) return { ok: false, code: 'BILL_PHOTO_REQUIRED' };
  return {
    ok: true,
    payload: {
      fundCode: input.fundCode,
      amountPaise,
      purpose,
      isWelfare: input.isWelfare,
      beneficiaryName: input.beneficiaryName.trim() || null,
      billPhotoRef,
      ...(billPhotoLocalId ? { billPhotoLocalId } : {}),
      paid: input.paid,
      businessDate: input.businessDate,
    },
  };
}

export function statusLabel(status: VoucherStatus): string {
  switch (status) {
    case 'awaiting_approval':
      return 'Awaiting approval';
    case 'approved':
      return 'Approved';
    case 'rejected':
      return 'Rejected';
    case 'rejected_paid_flagged':
      return 'Rejected but already paid: flagged for the committee';
  }
}

/** Hides approve and reject for roles that can never use them; the API still decides. */
export function canDecideVouchers(role: string | undefined, canApproveVouchers: boolean | undefined): boolean {
  return hasRight(role ?? '', 'approve_vouchers', { canApproveVouchers: canApproveVouchers === true });
}

export function decisionMessage(code: string): string {
  switch (code) {
    case 'SELF_APPROVAL_FORBIDDEN':
      return 'You cannot approve or reject your own voucher. Ask another approver.';
    case 'ALREADY_APPROVED':
      return 'You have already decided on this voucher.';
    case 'VOUCHER_NOT_AWAITING_APPROVAL':
      return 'This voucher is no longer waiting for approval. Refresh the list.';
    case 'FORBIDDEN':
      return 'Your role cannot approve vouchers.';
    case 'NETWORK':
      return 'No connection. Approvals need the internet; try again when online.';
    default:
      return `Could not complete this step (${code}).`;
  }
}

export type VoucherCallResult<T> = ({ ok: true } & T) | { ok: false; reason: string };

export async function authedCall(
  baseUrl: string,
  session: Session,
  path: string,
  init: RequestInit,
  fetchImpl: typeof fetch,
): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; reason: string }> {
  if (!session.institutionId) return { ok: false, reason: 'SIGNED_OUT' };
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        Authorization: `Bearer ${session.token}`,
        'x-institution-id': session.institutionId,
      },
    });
  } catch {
    return { ok: false, reason: 'NETWORK' };
  }
  let body: Record<string, unknown> = {};
  try {
    body = (await response.json()) as Record<string, unknown>;
  } catch {
    // keep empty body
  }
  if (!response.ok) return { ok: false, reason: typeof body.code === 'string' ? body.code : `HTTP_${response.status}` };
  return { ok: true, body };
}

/** Vouchers as the caller's role may see them (beneficiary names are redacted by the API). */
export async function listVouchers(
  baseUrl: string,
  session: Session,
  fetchImpl: typeof fetch = fetch,
): Promise<VoucherCallResult<{ vouchers: VoucherView[] }>> {
  const r = await authedCall(baseUrl, session, '/api/v1/vouchers', { method: 'GET' }, fetchImpl);
  return r.ok ? { ok: true, vouchers: (r.body.vouchers as VoucherView[]) ?? [] } : r;
}

/** Approvals are online only: the server decides, nothing is queued. */
export async function decideVoucher(
  baseUrl: string,
  session: Session,
  voucherId: string,
  decision: 'approved' | 'rejected',
  reason: string | undefined,
  fetchImpl: typeof fetch = fetch,
): Promise<VoucherCallResult<{ voucher: VoucherView }>> {
  const r = await authedCall(
    baseUrl,
    session,
    `/api/v1/vouchers/${encodeURIComponent(voucherId)}/decide`,
    { method: 'POST', body: JSON.stringify({ decision, reason }) },
    fetchImpl,
  );
  return r.ok ? { ok: true, voucher: r.body.voucher as VoucherView } : r;
}

/** Fetches a bill photo for display; the API checks the role and the mosque. */
export async function fetchBillPhoto(
  baseUrl: string,
  session: Session,
  ref: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; blob: Blob } | { ok: false; reason: string }> {
  if (!session.institutionId) return { ok: false, reason: 'SIGNED_OUT' };
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/api/v1/bill-photos/${encodeURIComponent(ref)}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${session.token}`, 'x-institution-id': session.institutionId },
    });
  } catch {
    return { ok: false, reason: 'NETWORK' };
  }
  if (response.ok) return { ok: true, blob: await response.blob() };
  let code = `HTTP_${response.status}`;
  try {
    const body = (await response.json()) as { code?: unknown };
    if (typeof body.code === 'string') code = body.code;
  } catch {
    // keep the HTTP status
  }
  return { ok: false, reason: code };
}
