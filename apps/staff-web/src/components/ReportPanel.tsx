import type { Locale } from '@hmsjd/i18n';
import { useState } from 'react';
import {
  canPublishReport,
  isYearMonth,
  nextRevision,
  previewReport,
  publishReport,
  type ReportPreview,
  reportMessage,
} from '../offline/report.ts';
import type { Session } from '../offline/session.ts';
import { A4ReportPrintView } from './A4ReportPrintView.tsx';

/** Real monthly totals from the server; the president approves and publishes (SSOT R-1 to R-4). */
export function ReportPanel({
  session,
  baseUrl,
  locale,
  today,
}: {
  session: Session | null;
  baseUrl: string;
  locale: Locale;
  today: string;
}) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [preview, setPreview] = useState<ReportPreview | null>(null);
  const [checked, setChecked] = useState(false);
  const [message, setMessage] = useState('');

  async function load(): Promise<ReportPreview | null> {
    if (!session) {
      setMessage('Sign in to see the report from the server.');
      return null;
    }
    const r = await previewReport(baseUrl, session, month);
    if (!r.ok) {
      setPreview(null);
      setMessage(reportMessage(r.reason));
      return null;
    }
    setPreview(r.preview);
    setChecked(false);
    return r.preview;
  }

  async function publish() {
    if (!session) return;
    const r = await publishReport(baseUrl, session, month);
    if (!r.ok) return setMessage(reportMessage(r.reason));
    await load();
    setMessage(`Published revision ${r.report.revision} of ${r.report.yearMonth}. It is now frozen and public.`);
  }

  return (
    <>
      <section className="card no-print">
        <h2>{locale === 'ur' ? 'ماہانہ رپورٹ' : 'Monthly report'}</h2>
        <label htmlFor="report-month">Month</label>
        <input
          id="report-month"
          type="month"
          className="field-input"
          value={month}
          onChange={(e) => {
            setMonth(e.target.value);
            setPreview(null);
            setMessage('');
          }}
        />
        <button type="button" className="btn" disabled={!isYearMonth(month)} onClick={load}>
          Load from server
        </button>
        {message && <p role="status">{message}</p>}
        {preview && canPublishReport(session?.role) && (
          <div className="field-group">
            <p>
              Publishing makes revision {nextRevision(preview)} of {preview.yearMonth} public as totals only. It cannot
              be edited; a later change becomes a new revision.
            </p>
            <label>
              <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} /> I checked these
              totals
            </label>
            <button type="button" className="btn btn-primary" disabled={!checked} onClick={publish}>
              Approve and publish
            </button>
          </div>
        )}
        {preview && !canPublishReport(session?.role) && (
          <p className="hint">Only the president approves and publishes. You can print this page.</p>
        )}
      </section>
      {preview && (
        <A4ReportPrintView
          locale={locale}
          mosqueName={preview.institutionName || 'Mosque'}
          yearMonth={preview.yearMonth}
          revision={nextRevision(preview)}
          generatedDate={today}
          rows={preview.funds}
        />
      )}
    </>
  );
}
