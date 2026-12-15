/** Words and timing for the phone sign-in screen (English and Urdu). */
import type { Locale } from '@hmsjd/i18n';

export const RESEND_AFTER_SECONDS = 30;

export type SignInError = 'INVALID_PHONE' | 'TOO_MANY' | 'NETWORK' | 'WRONG_CODE' | 'EXPIRED';

const ERRORS: Record<SignInError, [string, string]> = {
  INVALID_PHONE: ['Enter a ten-digit Indian mobile number.', 'دس ہندسوں کا بھارتی موبائل نمبر درج کریں۔'],
  TOO_MANY: ['Too many tries. Wait a few minutes and try again.', 'بہت زیادہ کوششیں۔ چند منٹ بعد دوبارہ کوشش کریں۔'],
  NETWORK: [
    'Could not reach the server. Check the internet and try again.',
    'سرور تک رسائی نہیں ہوئی۔ انٹرنیٹ دیکھیں اور دوبارہ کوشش کریں۔',
  ],
  WRONG_CODE: [
    'That code is not right. Check the six digits and try again.',
    'یہ کوڈ درست نہیں۔ چھ ہندسے دیکھیں اور دوبارہ کوشش کریں۔',
  ],
  EXPIRED: [
    'This code has expired. Go back and ask for a new one.',
    'اس کوڈ کی مدت ختم ہو گئی۔ واپس جا کر نیا کوڈ منگوائیں۔',
  ],
};

export function signInErrorText(locale: Locale, error: SignInError): string {
  return ERRORS[error][locale === 'ur' ? 1 : 0];
}

/** Whole seconds left before "Resend code" turns on (0 = ready). */
export function secondsUntilResend(sentAtMs: number, nowMs: number): number {
  return Math.max(0, Math.ceil(RESEND_AFTER_SECONDS - (nowMs - sentAtMs) / 1000));
}
