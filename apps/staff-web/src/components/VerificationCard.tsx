import type { Locale } from '@hmsjd/i18n';
import { useEffect, useRef, useState } from 'react';
import {
  canSeeVerification,
  DOCUMENT_KINDS,
  DOCUMENT_TYPES,
  type DocumentKind,
  fetchVerification,
  MAX_DOCUMENT_BYTES,
  submitVerification,
  uploadVerificationDocument,
  type VerificationView,
  verificationLabel,
  verificationMessage,
} from '../offline/registration.ts';
import type { Session } from '../offline/session.ts';
import { StatusChip } from './AppChrome.tsx';

const TEXT = {
  title: ['Masjid verification', 'مسجد کی تصدیق'],
  hold: [
    'The public page is on hold until this masjid is verified.',
    'جب تک یہ مسجد تصدیق شدہ نہیں ہوتی، عوامی صفحہ روکا ہوا ہے۔',
  ],
  kind: ['Document type', 'دستاویز کی قسم'],
  file: ['Choose a file', 'فائل منتخب کریں'],
  limits: ['JPEG, PNG, WebP or PDF, up to 5 MB.', 'JPEG، PNG، WebP یا PDF، زیادہ سے زیادہ 5 ایم بی۔'],
  upload: ['Upload', 'اپ لوڈ کریں'],
  uploaded: ['Uploaded documents', 'اپ لوڈ شدہ دستاویزات'],
  submit: ['Submit for review', 'جائزے کے لیے بھیجیں'],
  resubmit: ['Submit again', 'دوبارہ بھیجیں'],
  waiting: ['Submitted. Waiting for review.', 'بھیج دیا گیا۔ جائزے کا انتظار ہے۔'],
  privacy: [
    'Documents are sent straight to the server and are not kept on this phone.',
    'دستاویزات سیدھی سرور کو بھیجی جاتی ہیں اور اس فون پر محفوظ نہیں رہتیں۔',
  ],
  working: ['Please wait…', 'براہ کرم انتظار کریں…'],
} as const;

const KIND_LABEL: Record<DocumentKind, [string, string]> = {
  registration_certificate: ['Registration certificate', 'رجسٹریشن سرٹیفکیٹ'],
  president_id: ["President's ID", 'صدر کا شناختی کارڈ'],
  other: ['Other document', 'دوسری دستاویز'],
};

/**
 * Home card for the president only. Documents are identity papers: the chosen file is held in memory (component
 * state) until it is uploaded, never put in localStorage, IndexedDB or the offline queue, and never logged.
 * Everything here needs the internet and is never queued.
 */
export function VerificationCard({
  locale,
  baseUrl,
  session,
  status,
}: {
  locale: Locale;
  baseUrl: string;
  session: Session;
  /** The masjid status from the memberships list, shown until the first fresh answer arrives. */
  status?: string;
}) {
  const w = (k: keyof typeof TEXT) => TEXT[k][locale === 'ur' ? 1 : 0];
  const [view, setView] = useState<VerificationView | null>(null);
  const [kind, setKind] = useState<DocumentKind>('registration_certificate');
  const [file, setFile] = useState<File | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  // One key per chosen file: a retried upload of the same file is not stored twice.
  const keyRef = useRef('');

  useEffect(() => {
    if (!canSeeVerification(session.role) || !navigator.onLine) return;
    void fetchVerification(baseUrl, session).then((r) => r.ok && setView(r.verification));
  }, [baseUrl, session]);

  if (!canSeeVerification(session.role)) return null;

  const current = (view?.status ?? status ?? 'pending') as 'pending' | 'verified' | 'rejected';
  const label = verificationLabel(current, locale, view?.statusReason);

  async function reload() {
    const r = await fetchVerification(baseUrl, session);
    if (r.ok) setView(r.verification);
  }

  function choose(next: File | null) {
    setMessage('');
    if (next && next.size > MAX_DOCUMENT_BYTES) return fail('FILE_TOO_LARGE');
    if (next && !(DOCUMENT_TYPES as readonly string[]).includes(next.type)) return fail('UNSUPPORTED_MEDIA_TYPE');
    keyRef.current = crypto.randomUUID();
    setFile(next);
  }
  function fail(code: string) {
    setFile(null);
    setMessage(verificationMessage(code, locale));
  }
  function online(): boolean {
    if (navigator.onLine) return true;
    setMessage(verificationMessage('NETWORK', locale));
    return false;
  }

  async function upload() {
    if (!file || !online()) return;
    setBusy(true);
    setMessage('');
    const r = await uploadVerificationDocument(baseUrl, session, kind, file, fetch, keyRef.current);
    setBusy(false);
    if (!r.ok) return setMessage(verificationMessage(r.reason, locale));
    setFile(null);
    await reload();
  }

  async function submit() {
    if (!online()) return;
    setBusy(true);
    setMessage('');
    const r = await submitVerification(baseUrl, session);
    setBusy(false);
    if (!r.ok) return setMessage(verificationMessage(r.reason, locale));
    await reload();
  }

  const waiting = current === 'pending' && view?.submitted === true;

  return (
    <section className="card verify-card" aria-label={w('title')}>
      <h2>{w('title')}</h2>
      <p className="center-text">
        <StatusChip tone={label.tone}>{label.text}</StatusChip>
      </p>
      {current !== 'verified' && <p className="hint center-text">{w('hold')}</p>}
      {current !== 'verified' && (
        <>
          <div className="field-group">
            <label htmlFor="verify-kind">{w('kind')}</label>
            <select
              id="verify-kind"
              className="field-input"
              value={kind}
              onChange={(e) => setKind(e.target.value as DocumentKind)}
            >
              {DOCUMENT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k][locale === 'ur' ? 1 : 0]}
                </option>
              ))}
            </select>
            <label htmlFor="verify-file">{w('file')}</label>
            <input
              id="verify-file"
              type="file"
              className="field-input"
              accept={DOCUMENT_TYPES.join(',')}
              onChange={(e) => choose(e.target.files?.[0] ?? null)}
            />
            <p className="hint">{w('limits')}</p>
          </div>
          <button type="button" className="btn" disabled={busy || !file} onClick={() => void upload()}>
            {busy ? w('working') : w('upload')}
          </button>
          {view && view.documents.length > 0 && (
            <div>
              <p className="eyebrow">{w('uploaded')}</p>
              <ul className="plain-list">
                {view.documents.map((d) => (
                  <li key={d.id}>{KIND_LABEL[d.kind]?.[locale === 'ur' ? 1 : 0] ?? d.kind}</li>
                ))}
              </ul>
            </div>
          )}
          {waiting ? (
            <p role="status" className="center-text">
              {w('waiting')}
            </p>
          ) : (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void submit()}>
              {current === 'rejected' ? w('resubmit') : w('submit')}
            </button>
          )}
          <p className="hint center-text">{w('privacy')}</p>
        </>
      )}
      {message && <p role="alert">{message}</p>}
    </section>
  );
}
