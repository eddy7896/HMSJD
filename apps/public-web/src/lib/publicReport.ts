import { formatInrPaise, type Locale } from '@hmsjd/i18n';

export interface PublicFundRow {
  fundCode: string;
  openingPaise: number;
  totalInPaise: number;
  totalOutPaise: number;
  closingPaise: number;
}

export interface PublicMonthlyReport {
  institutionId: string;
  institutionName: string;
  yearMonth: string;
  revision: number;
  publishedAt: string;
  funds: PublicFundRow[];
}

export interface PublicReportDisplayRow {
  fundCode: string;
  openingFormatted: string;
  totalInFormatted: string;
  totalOutFormatted: string;
  closingFormatted: string;
}

const FUND_LABELS: Record<Locale, Record<string, string>> = {
  en: {
    general: 'General',
    property_income: 'Property income',
    capital: 'Capital',
    zakat: 'Zakat',
    sadaqat: 'Sadaqat',
    fitr: 'Fitr',
    imdad: 'Imdad',
    welfare: 'Welfare funds',
  },
  ur: {
    general: 'عمومی فنڈ',
    property_income: 'جائیداد آمدنی',
    capital: 'سرمایہ',
    zakat: 'زکوٰۃ',
    sadaqat: 'صدقات',
    fitr: 'فطرانہ',
    imdad: 'امداد',
    welfare: 'فلاحی فنڈ',
  },
};

/**
 * Formats a PublicMonthlyReport into strictly totals-only display rows (E-REP).
 */
export function formatReportRows(report: PublicMonthlyReport, locale: Locale): PublicReportDisplayRow[] {
  const labels = FUND_LABELS[locale] ?? FUND_LABELS.en;
  return report.funds.map((f) => ({
    fundCode: labels[f.fundCode] ?? f.fundCode,
    openingFormatted: formatInrPaise(f.openingPaise),
    totalInFormatted: formatInrPaise(f.totalInPaise),
    totalOutFormatted: formatInrPaise(f.totalOutPaise),
    closingFormatted: formatInrPaise(f.closingPaise),
  }));
}

/**
 * Fetches an approved monthly report from the API on the server (code rule UI-6).
 */
export async function fetchPublicMonthlyReport(
  institutionId: string,
  yearMonth: string,
): Promise<{ report: PublicMonthlyReport; revisionsCount: number } | null> {
  const baseUrl = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:3001';
  const url = `${baseUrl}/api/v1/public/reports/${encodeURIComponent(institutionId)}/${encodeURIComponent(yearMonth)}`;
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as { report?: PublicMonthlyReport; revisionsCount?: number };
    if (!data.report) return null;
    return { report: data.report, revisionsCount: data.revisionsCount ?? 1 };
  } catch {
    return null;
  }
}
