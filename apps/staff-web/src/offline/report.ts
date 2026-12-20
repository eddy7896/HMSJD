/**
 * Monthly report: preview the totals, then the president or a vice president approves and publishes (SSOT R-1 to R-4).
 * The API checks everything (waiting vouchers, waiting corrections, who may publish); this file prepares
 * input and words the answers. Needs the internet (R-2).
 */
import { hasRight } from '@hmsjd/permissions';
import type { Session } from './session.ts';
import { authedCall, type VoucherCallResult } from './voucher.ts';

export interface ReportFundRow {
  fundCode: string;
  openingPaise: number;
  totalInPaise: number;
  totalOutPaise: number;
  closingPaise: number;
}

export interface ReportPreview {
  yearMonth: string;
  institutionName: string;
  publishedRevisions: number;
  funds: ReportFundRow[];
}

export interface PublishedReport {
  yearMonth: string;
  revision: number;
  publishedAt: string;
  institutionName: string;
}

export function isYearMonth(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function canPublishReport(role: string | undefined): boolean {
  return hasRight(role ?? '', 'approve_publish_reports');
}

/** The revision a publish would create now: 1 for the first, then 2, 3 for a late entry (R-4). */
export function nextRevision(preview: Pick<ReportPreview, 'publishedRevisions'>): number {
  return preview.publishedRevisions + 1;
}

const NOT_VERIFIED: [string, string] = [
  'The public page is on hold until the owner verifies this masjid.',
  'جب تک مالک اس مسجد کی تصدیق نہیں کرتا، عوامی صفحہ روکا ہوا ہے۔',
];

export function reportMessage(code: string, locale: 'en' | 'ur' = 'en'): string {
  switch (code) {
    case 'INSTITUTION_NOT_VERIFIED':
      return NOT_VERIFIED[locale === 'ur' ? 1 : 0];
    case 'VOUCHERS_AWAITING_APPROVAL':
      return 'A voucher of this month still waits for approval. Decide it first, then publish.';
    case 'CORRECTIONS_PENDING':
      return 'A correction is still waiting for the president or a vice president. Decide it first, then publish.';
    case 'FORBIDDEN':
      return 'Only the president or a vice president approves and publishes a report.';
    case 'VALIDATION_FAILED':
      return 'Pick a month.';
    case 'NETWORK':
      return 'No connection. A report needs the internet; try again when online.';
    default:
      return `Could not complete this step (${code}).`;
  }
}

export async function previewReport(
  baseUrl: string,
  session: Session,
  yearMonth: string,
  fetchImpl: typeof fetch = fetch,
): Promise<VoucherCallResult<{ preview: ReportPreview }>> {
  if (!isYearMonth(yearMonth)) return { ok: false, reason: 'VALIDATION_FAILED' };
  const r = await authedCall(
    baseUrl,
    session,
    `/api/v1/reports/${encodeURIComponent(yearMonth)}/preview`,
    { method: 'GET' },
    fetchImpl,
  );
  return r.ok ? { ok: true, preview: r.body as unknown as ReportPreview } : r;
}

export async function publishReport(
  baseUrl: string,
  session: Session,
  yearMonth: string,
  fetchImpl: typeof fetch = fetch,
): Promise<VoucherCallResult<{ report: PublishedReport }>> {
  if (!isYearMonth(yearMonth)) return { ok: false, reason: 'VALIDATION_FAILED' };
  const r = await authedCall(
    baseUrl,
    session,
    `/api/v1/reports/${encodeURIComponent(yearMonth)}/publish`,
    { method: 'POST', body: JSON.stringify({}) },
    fetchImpl,
  );
  return r.ok ? { ok: true, report: r.body.report as PublishedReport } : r;
}
