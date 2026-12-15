import { getDirection, type Locale, t } from '@hmsjd/i18n';
import Link from 'next/link';
import { fetchPublicMonthlyReport, formatReportRows } from '../../../../lib/publicReport.ts';
import { Icon } from '../../../Icon.tsx';
import { PublicHero } from '../../../PublicHero.tsx';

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
  const ur = locale === 'ur';

  const result = await fetchPublicMonthlyReport(institutionId, yearMonth);
  const rows = result ? formatReportRows(result.report, locale) : [];

  return (
    <main className="public-shell" dir={dir} lang={locale}>
      <PublicHero
        title={result ? result.report.institutionName : t(locale, 'app.publicTitle')}
        subtitle={ur ? `ماہانہ عوامی خلاصہ · ${yearMonth}` : `Monthly public summary · ${yearMonth}`}
        action={
          <Link className="lang-link" href={`/reports/${institutionId}/${yearMonth}?lang=${nextLocale}`}>
            <Icon name="globe" />
            {nextLocale === 'ur' ? t('ur', 'lang.urdu') : t('en', 'lang.english')}
          </Link>
        }
      />

      {!result ? (
        <section className="empty">
          <p>{ur ? 'اس مہینے کی شائع شدہ رپورٹ دستیاب نہیں ہے۔' : 'No published report found for this month.'}</p>
        </section>
      ) : (
        <>
          <section className="summary">
            <h2>{yearMonth}</h2>
            <div className="chips">
              <span className="chip is-ok">
                <Icon name="check" />
                {ur ? 'منظور شدہ اور شائع' : 'Approved and published'}
              </span>
              <span className="chip">
                <Icon name="calendar" />
                {ur ? 'شائع شدہ: ' : 'Published: '}
                {result.report.publishedAt.slice(0, 10)}
              </span>
              {result.report.revision > 1 && (
                <span className="chip">
                  <Icon name="clock" />
                  {ur ? `نظر ثانی ${result.report.revision}` : `Revision ${result.report.revision}`}
                </span>
              )}
            </div>
            {result.report.revision > 1 && (
              <p>
                {ur
                  ? 'یہ نظر ثانی شدہ رپورٹ ہے؛ پرانے ورژن محفوظ ہیں۔'
                  : 'This is a revised report; earlier versions are kept.'}
              </p>
            )}
          </section>

          <ul className="funds">
            {rows.map((row) => (
              <li key={row.fundCode} className="fund-card">
                <div className="fund-head">
                  <h3 className="fund-name">{row.fundCode}</h3>
                  <p className="fund-closing">
                    <span className="eyebrow">{ur ? 'اختتامی' : 'Closing'}</span>
                    {row.closingFormatted}
                  </p>
                </div>
                <dl className="fund-figures">
                  <div>
                    <dt>{ur ? 'ابتدائی' : 'Opening'}</dt>
                    <dd>{row.openingFormatted}</dd>
                  </div>
                  <div>
                    <dt>{ur ? 'کل آمدنی' : 'Total in'}</dt>
                    <dd>{row.totalInFormatted}</dd>
                  </div>
                  <div>
                    <dt>{ur ? 'کل خرچ' : 'Total out'}</dt>
                    <dd>{row.totalOutFormatted}</dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>

          <p className="note">
            <Icon name="shield" />
            {ur
              ? 'صرف کل رقوم۔ کوئی نام یا ذاتی تفصیل نہیں۔'
              : 'Totals only. No names and no personal details are published.'}
          </p>
          <div className="skyline" aria-hidden="true" />
        </>
      )}
    </main>
  );
}
