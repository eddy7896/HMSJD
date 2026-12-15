import { getDirection, type Locale, t } from '@hmsjd/i18n';
import Link from 'next/link';
import { fetchPublicMonthlyReport, formatReportRows } from '../../../../lib/publicReport.ts';

interface PageProps {
  params: Promise<{ institutionId: string; yearMonth: string }>;
  searchParams: Promise<{ lang?: string }>;
}

export default async function PublicMonthlyReportPage({ params, searchParams }: PageProps) {
  const { institutionId, yearMonth } = await params;
  const { lang } = await searchParams;
  const locale: Locale = lang === 'ur' ? 'ur' : 'en';
  const dir = getDirection(locale);
  const nextLocale: Locale = locale === 'en' ? 'ur' : 'en';

  const result = await fetchPublicMonthlyReport(institutionId, yearMonth);

  return (
    <main className="public-shell" dir={dir} lang={locale}>
      <header className="public-header">
        <h1>{t(locale, 'app.publicTitle')}</h1>
        <Link className="lang-link" href={`/reports/${institutionId}/${yearMonth}?lang=${nextLocale}`}>
          {nextLocale === 'ur' ? t('ur', 'lang.urdu') : t('en', 'lang.english')}
        </Link>
      </header>

      {!result ? (
        <section className="report-card">
          <p>
            {locale === 'ur'
              ? 'اس مہینے کی شائع شدہ رپورٹ دستیاب نہیں ہے۔'
              : 'No published report found for this month.'}
          </p>
        </section>
      ) : (
        <section className="report-card">
          <h2>
            {result.report.institutionName} — {result.report.yearMonth} (v{result.report.revision})
          </h2>
          <p>
            {locale === 'ur' ? 'شائع شدہ: ' : 'Published: '}
            {result.report.publishedAt.slice(0, 10)}
            {result.report.revision > 1
              ? locale === 'ur'
                ? ` — یہ نظر ثانی شدہ رپورٹ ہے (نظر ثانی ${result.report.revision})۔`
                : ` — revised report (revision ${result.report.revision}); earlier versions are kept.`
              : ''}
          </p>
          <div className="table-scroll">
            <table className="totals-table">
              <thead>
                <tr>
                  <th>{locale === 'ur' ? 'فنڈ' : 'Fund'}</th>
                  <th>{locale === 'ur' ? 'ابتدائی بیلنس' : 'Opening'}</th>
                  <th>{locale === 'ur' ? 'کل آمدنی' : 'Total In'}</th>
                  <th>{locale === 'ur' ? 'کل خرچ' : 'Total Out'}</th>
                  <th>{locale === 'ur' ? 'اختتامی بیلنس' : 'Closing'}</th>
                </tr>
              </thead>
              <tbody>
                {formatReportRows(result.report, locale).map((row) => (
                  <tr key={row.fundCode}>
                    <td>{row.fundCode}</td>
                    <td>{row.openingFormatted}</td>
                    <td>{row.totalInFormatted}</td>
                    <td>{row.totalOutFormatted}</td>
                    <td>{row.closingFormatted}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  );
}
