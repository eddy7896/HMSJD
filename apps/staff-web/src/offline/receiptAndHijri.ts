import { formatInrPaise, type Locale } from '@hmsjd/i18n';

/**
 * Formats a standard YYYY-MM-DD date beside a provisional Hijri date (ADR-0007 item 13).
 */
export function formatDateWithHijri(isoDate: string, locale: Locale): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) {
    return isoDate;
  }
  const intlLocale = locale === 'ur' ? 'ur-PK-u-ca-islamic-umalqura' : 'en-IN-u-ca-islamic-umalqura';
  try {
    const hijri = new Intl.DateTimeFormat(intlLocale, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    }).format(date);
    return `${isoDate} (${hijri})`;
  } catch {
    return isoDate;
  }
}

export interface ReceiptInput {
  mosqueName: string;
  householdHead: string;
  amountPaise: number;
  fundCode: string;
  businessDate: string;
  receiptNumber?: string | null;
  locale: Locale;
}

/**
 * Builds a shareable chanda receipt text; receipt number appears only after sync (SSOT H-6).
 */
export function buildShareableReceiptText(input: ReceiptInput): string {
  const amount = formatInrPaise(input.amountPaise);
  const dateDisplay = formatDateWithHijri(input.businessDate, input.locale);
  const receiptNo = input.receiptNumber?.trim()
    ? input.receiptNumber
    : input.locale === 'ur'
      ? 'ہم آہنگی کے بعد جاری ہوگا'
      : 'Pending sync';

  if (input.locale === 'ur') {
    return [
      `${input.mosqueName}`,
      `رسید نمبر: ${receiptNo}`,
      `نام: ${input.householdHead}`,
      `فنڈ: ${input.fundCode}`,
      `رقم: ${amount}`,
      `تاریخ: ${dateDisplay}`,
    ].join('\n');
  }

  return [
    `${input.mosqueName}`,
    `Receipt: ${receiptNo}`,
    `Household: ${input.householdHead}`,
    `Fund: ${input.fundCode}`,
    `Amount: ${amount}`,
    `Date: ${dateDisplay}`,
  ].join('\n');
}
