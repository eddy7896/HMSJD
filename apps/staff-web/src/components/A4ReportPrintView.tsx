import { formatInrPaise, getDirection, type Locale } from '@hmsjd/i18n';
import { fundLabel } from '../offline/funds.ts';
import { formatDateWithHijri } from '../offline/receiptAndHijri.ts';

export interface PrintableFundRow {
  fundCode: string;
  openingPaise: number;
  totalInPaise: number;
  totalOutPaise: number;
  closingPaise: number;
}

interface A4ReportPrintViewProps {
  locale: Locale;
  mosqueName: string;
  yearMonth: string;
  revision: number;
  generatedDate: string;
  rows: PrintableFundRow[];
}

/**
 * A4 printable monthly report view in English (LTR) and Urdu (RTL) for browser-to-PDF print (P3-2, ADR-0020).
 */
export function A4ReportPrintView({
  locale,
  mosqueName,
  yearMonth,
  revision,
  generatedDate,
  rows,
}: A4ReportPrintViewProps) {
  const dir = getDirection(locale);

  return (
    <section className="card a4-print-sheet" dir={dir} lang={locale}>
      <header className="app-header">
        <div>
          <h2>{mosqueName}</h2>
          <p>
            {locale === 'ur'
              ? `ماہانہ رپورٹ: ${yearMonth} (نظر ثانی ${revision})`
              : `Monthly Report: ${yearMonth} (Rev ${revision})`}
          </p>
          <p>{formatDateWithHijri(generatedDate, locale)}</p>
        </div>
        <button type="button" className="btn btn-primary no-print" onClick={() => window.print()}>
          {locale === 'ur' ? 'A4 پرنٹ / PDF محفوظ کریں' : 'Print A4 / Save PDF'}
        </button>
      </header>

      <table className="a4-table">
        <thead>
          <tr>
            <th>{locale === 'ur' ? 'فنڈ' : 'Fund'}</th>
            <th>{locale === 'ur' ? 'ابتدائی' : 'Opening'}</th>
            <th>{locale === 'ur' ? 'آمدنی' : 'In'}</th>
            <th>{locale === 'ur' ? 'خرچ' : 'Out'}</th>
            <th>{locale === 'ur' ? 'اختتامی' : 'Closing'}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.fundCode}>
              <td>{fundLabel(row.fundCode)}</td>
              <td>{formatInrPaise(row.openingPaise)}</td>
              <td>{formatInrPaise(row.totalInPaise)}</td>
              <td>{formatInrPaise(row.totalOutPaise)}</td>
              <td>{formatInrPaise(row.closingPaise)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
