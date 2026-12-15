import type { Locale } from '@hmsjd/i18n';
import { useEffect, useState } from 'react';
import { normalizeIndianPhone, type PhoneAuth } from '../offline/firebaseAuth.ts';
import type { Session } from '../offline/session.ts';
import { secondsUntilResend, type SignInError, signInErrorText } from '../offline/signInText.ts';

export const RECAPTCHA_CONTAINER_ID = 'recaptcha-container';

const TEXT = {
  title: ['Sign in', 'سائن اِن'],
  phoneLabel: ['Mobile number', 'موبائل نمبر'],
  phoneHint: ['We send a six-digit code by SMS.', 'ہم ایس ایم ایس سے چھ ہندسوں کا کوڈ بھیجتے ہیں۔'],
  sendCode: ['Send code', 'کوڈ بھیجیں'],
  codeLabel: ['Six-digit code', 'چھ ہندسوں کا کوڈ'],
  codeSentTo: ['Code sent to', 'کوڈ بھیجا گیا'],
  verify: ['Sign in', 'سائن اِن'],
  back: ['Back', 'واپس'],
  resend: ['Resend code', 'کوڈ دوبارہ بھیجیں'],
  resendIn: ['Resend in', 'دوبارہ بھیجیں'],
  seconds: ['s', 'سیکنڈ'],
  working: ['Please wait…', 'براہ کرم انتظار کریں…'],
} as const;

type Key = keyof typeof TEXT;

export function SignIn({
  locale,
  auth,
  onSignedIn,
}: {
  locale: Locale;
  auth: PhoneAuth;
  /** Returns an error to show inside the card when sign-in could not finish. */
  onSignedIn: (session: Session) => Promise<SignInError | undefined>;
}) {
  const w = (key: Key) => TEXT[key][locale === 'ur' ? 1 : 0];
  const [step, setStep] = useState<'number' | 'code'>('number');
  const [phoneInput, setPhoneInput] = useState('');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<SignInError | null>(null);
  const [busy, setBusy] = useState(false);
  const [sentAt, setSentAt] = useState(0);
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (step !== 'code') return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [step]);

  async function send(target: string) {
    setBusy(true);
    setError(null);
    const r = await auth.sendCode(target);
    setBusy(false);
    if (r !== 'sent') {
      setError(r.error);
      return false;
    }
    setSentAt(Date.now());
    return true;
  }

  async function handleNumber(event: React.FormEvent) {
    event.preventDefault();
    const normalized = normalizeIndianPhone(phoneInput);
    if (!normalized) {
      setError('INVALID_PHONE');
      return;
    }
    if (await send(normalized)) {
      setPhone(normalized);
      setCode('');
      setStep('code');
    }
  }

  async function handleCode(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await auth.confirmCode(code);
      if ('error' in r) {
        setError(r.error);
        return;
      }
      const failure = await onSignedIn(r);
      if (failure) {
        // Back to the number step with the error shown here; the card is not remounted, so the error stays.
        setError(failure);
        setStep('number');
      }
    } finally {
      setBusy(false);
    }
  }

  const left = secondsUntilResend(sentAt, now);

  return (
    <section className="card signin-card">
      <h2>{w('title')}</h2>
      {step === 'number' ? (
        <form onSubmit={handleNumber} className="field-group">
          <label htmlFor="signin-phone">{w('phoneLabel')}</label>
          <input
            id="signin-phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            dir="ltr"
            className="field-input signin-input"
            placeholder="+91"
            value={phoneInput}
            onChange={(e) => setPhoneInput(e.target.value)}
          />
          <p className="hint">{w('phoneHint')}</p>
          {error && <p role="alert">{signInErrorText(locale, error)}</p>}
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? w('working') : w('sendCode')}
          </button>
        </form>
      ) : (
        <form onSubmit={handleCode} className="field-group">
          <p className="hint">
            {w('codeSentTo')} <bdi dir="ltr">{phone}</bdi>
          </p>
          <label htmlFor="signin-code">{w('codeLabel')}</label>
          <input
            id="signin-code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            dir="ltr"
            className="field-input signin-input signin-code"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          />
          {error && <p role="alert">{signInErrorText(locale, error)}</p>}
          <button type="submit" className="btn btn-primary" disabled={busy || code.length !== 6}>
            {busy ? w('working') : w('verify')}
          </button>
          <button type="button" className="btn" disabled={busy || left > 0} onClick={() => void send(phone)}>
            {left > 0 ? `${w('resendIn')} ${left} ${w('seconds')}` : w('resend')}
          </button>
          <button
            type="button"
            className="btn btn-quiet"
            disabled={busy}
            onClick={() => {
              setError(null);
              setStep('number');
            }}
          >
            {w('back')}
          </button>
        </form>
      )}
      <div id={RECAPTCHA_CONTAINER_ID} />
    </section>
  );
}
