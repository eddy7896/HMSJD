import type { Locale } from '@hmsjd/i18n';
import { useState } from 'react';
import { registerMasjid, registrationMessage } from '../offline/registration.ts';
import type { Session } from '../offline/session.ts';

const TEXT = {
  title: ['Register your masjid', 'اپنی مسجد رجسٹر کریں'],
  name: ['Masjid name', 'مسجد کا نام'],
  town: ['Town', 'شہر'],
  register: ['Register', 'رجسٹر کریں'],
  working: ['Please wait…', 'براہ کرم انتظار کریں…'],
  invite: ['Or ask your president to invite you', 'یا اپنے صدر سے کہیں کہ وہ آپ کو مدعو کریں'],
  signOut: ['Sign out', 'سائن آؤٹ'],
  refreshFailed: [
    'Your masjid is registered, but we could not load it yet. Check the internet and try again.',
    'آپ کی مسجد رجسٹر ہو گئی ہے، مگر ابھی لوڈ نہیں ہو سکی۔ انٹرنیٹ دیکھیں اور دوبارہ کوشش کریں۔',
  ],
  retry: ['Try again', 'دوبارہ کوشش کریں'],
} as const;

/**
 * Shown to a signed-in person with no masjid. Online only: registering is never queued, so offline it says so
 * instead of saving anything. Success makes this person the president of a pending masjid.
 */
export function RegisterMasjid({
  locale,
  baseUrl,
  session,
  onRegistered,
  onSignOut,
}: {
  locale: Locale;
  baseUrl: string;
  session: Session;
  /** Refresh memberships so the new president enters the app. */
  onRegistered: () => Promise<boolean>;
  onSignOut: () => void;
}) {
  const w = (k: keyof typeof TEXT) => TEXT[k][locale === 'ur' ? 1 : 0];
  const [name, setName] = useState('');
  const [town, setTown] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Registered, but the membership refresh failed: retry only the refresh, never register a second masjid.
  const [needsRefresh, setNeedsRefresh] = useState(false);

  async function refresh() {
    setBusy(true);
    setNeedsRefresh(!(await onRegistered()));
    setBusy(false);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!navigator.onLine) {
      setError(registrationMessage('NETWORK', locale));
      return;
    }
    setBusy(true);
    setError('');
    const r = await registerMasjid(baseUrl, session, { name, town });
    if (!r.ok) {
      setBusy(false);
      setError(registrationMessage(r.reason, locale));
      return;
    }
    await refresh();
  }

  return (
    <section className="card signin-card">
      <h2>{w('title')}</h2>
      {needsRefresh ? (
        <>
          <p role="alert" className="center-text">
            {w('refreshFailed')}
          </p>
          <button type="button" className="btn btn-primary btn-large" disabled={busy} onClick={() => void refresh()}>
            {busy ? w('working') : w('retry')}
          </button>
        </>
      ) : (
        <form onSubmit={submit} className="field-group">
          <label htmlFor="register-name">{w('name')}</label>
          <input
            id="register-name"
            className="field-input signin-input"
            autoComplete="organization"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <label htmlFor="register-town">{w('town')}</label>
          <input
            id="register-town"
            className="field-input signin-input"
            autoComplete="address-level2"
            value={town}
            onChange={(e) => setTown(e.target.value)}
          />
          {error && <p role="alert">{error}</p>}
          <button type="submit" className="btn btn-primary btn-large" disabled={busy || !name.trim() || !town.trim()}>
            {busy ? w('working') : w('register')}
          </button>
        </form>
      )}
      <p className="hint center-text">{w('invite')}</p>
      <button type="button" className="btn btn-quiet" onClick={onSignOut}>
        {w('signOut')}
      </button>
    </section>
  );
}
