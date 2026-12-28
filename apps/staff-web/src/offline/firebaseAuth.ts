/**
 * Phone-code sign-in with Firebase Authentication (ADR-0002, ADR-0023). Firebase is used for sign-in only: this
 * file touches `@firebase/app` and `@firebase/auth` and nothing else (no Firestore, no Google or other providers).
 * The Firebase calls sit behind `PhoneAuthDeps` so the logic is testable without the SDK.
 */
import type { Session } from './session.ts';

/**
 * `+91` followed by ten digits, or null. Two deliberate rules beyond the brief (owner ruling): the first digit must
 * be 6 to 9 (only real Indian mobile numbers; a wrong number would waste an SMS), and spaces or hyphens are
 * accepted inside the number in every form.
 */
export function normalizeIndianPhone(input: string): string | null {
  const compact = input.replace(/[\s-]/g, '');
  const m = /^(?:\+91|0)?([6-9]\d{9})$/.exec(compact);
  return m ? `+91${m[1]}` : null;
}

export interface PhoneUser {
  uid: string;
  getIdToken(forceRefresh?: boolean): Promise<string>;
}

export interface PhoneConfirmation {
  confirm(code: string): Promise<PhoneUser>;
}

export interface PhoneAuthDeps {
  requestCode(phoneE164: string): Promise<PhoneConfirmation>;
  /** The user Firebase remembers on this device (waits for Firebase to finish restoring), or null. */
  currentUser(): Promise<PhoneUser | null>;
  signOut(): Promise<void>;
}

export type SendError = 'INVALID_PHONE' | 'TOO_MANY' | 'NETWORK';
export type ConfirmError = 'WRONG_CODE' | 'EXPIRED' | 'TOO_MANY' | 'NETWORK';

export interface PhoneAuth {
  sendCode(phoneE164: string): Promise<'sent' | { error: SendError }>;
  confirmCode(code: string): Promise<Session | { error: ConfirmError }>;
  /** A fresh ID token for API calls, or null when signed out or the token cannot be refreshed (offline). */
  getToken(expectedUid?: string): Promise<string | null>;
  /** The restored Firebase user's uid, null when Firebase finished and has no user, undefined when unknown (offline). */
  currentUid(): Promise<string | null | undefined>;
  signOut(): Promise<void>;
}

function codeOf(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : '';
}

function sendErrorFor(code: string): SendError {
  if (code === 'auth/invalid-phone-number' || code === 'auth/missing-phone-number') return 'INVALID_PHONE';
  if (code === 'auth/too-many-requests' || code === 'auth/quota-exceeded') return 'TOO_MANY';
  return 'NETWORK';
}

function confirmErrorFor(code: string): ConfirmError {
  if (code === 'auth/invalid-verification-code') return 'WRONG_CODE';
  if (code === 'auth/too-many-requests' || code === 'auth/quota-exceeded') return 'TOO_MANY';
  if (code === 'auth/code-expired' || code === 'auth/invalid-verification-id' || code === 'auth/session-expired') {
    return 'EXPIRED';
  }
  return 'NETWORK';
}

export function createPhoneAuth(deps: PhoneAuthDeps): PhoneAuth {
  let pending: PhoneConfirmation | null = null;
  let signedIn: PhoneUser | null = null;

  return {
    async sendCode(phoneE164) {
      if (normalizeIndianPhone(phoneE164) !== phoneE164) return { error: 'INVALID_PHONE' };
      try {
        pending = await deps.requestCode(phoneE164);
        return 'sent';
      } catch (error) {
        pending = null;
        return { error: sendErrorFor(codeOf(error)) };
      }
    },

    async confirmCode(code) {
      if (!pending) return { error: 'EXPIRED' };
      if (!/^\d{6}$/.test(code)) return { error: 'WRONG_CODE' };
      try {
        const user = await pending.confirm(code);
        const token = await user.getIdToken();
        signedIn = user;
        pending = null;
        return { uid: user.uid, token, institutionId: null };
      } catch (error) {
        return { error: confirmErrorFor(codeOf(error)) };
      }
    },

    async getToken(expectedUid) {
      try {
        const user = signedIn ?? (await deps.currentUser());
        if (!user) return null;
        signedIn = user;
        // Never hand one person's token to another person's session.
        if (expectedUid !== undefined && user.uid !== expectedUid) return null;
        // The SDK returns the cached token and renews it by itself shortly before it expires.
        return await user.getIdToken();
      } catch {
        return null;
      }
    },

    async currentUid() {
      try {
        return (signedIn ?? (await deps.currentUser()))?.uid ?? null;
      } catch {
        return undefined;
      }
    },

    async signOut() {
      pending = null;
      signedIn = null;
      await deps.signOut();
    },
  };
}

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  /** Local Firebase Auth emulator address, for example http://127.0.0.1:9099 (development only). */
  emulatorUrl?: string;
}

/**
 * The real Firebase layer. The SDK is loaded on first use, so the offline shell does not pay for it. The
 * invisible reCAPTCHA needs an empty element on the page: pass its id.
 */
export function createFirebasePhoneAuth(config: FirebaseWebConfig, recaptchaContainerId: string): PhoneAuth {
  let authPromise: Promise<import('@firebase/auth').Auth> | null = null;

  function getAuthInstance() {
    if (authPromise) return authPromise;
    const p: Promise<import('@firebase/auth').Auth> = (async () => {
      const [{ initializeApp }, authSdk] = await Promise.all([import('@firebase/app'), import('@firebase/auth')]);
      const app = initializeApp({
        apiKey: config.apiKey,
        authDomain: config.authDomain,
        projectId: config.projectId,
        appId: config.appId,
      });
      // Sign-in lasts for the tab only (closing the tab signs out), matching the app's sessionStorage session.
      const auth = authSdk.initializeAuth(app, { persistence: authSdk.browserSessionPersistence });
      if (config.emulatorUrl) authSdk.connectAuthEmulator(auth, config.emulatorUrl, { disableWarnings: true });
      return auth;
    })();
    authPromise = p;
    // A failed SDK load (offline) must not be cached forever: the next call tries again.
    p.catch(() => {
      if (authPromise === p) authPromise = null;
    });
    return p;
  }

  return createPhoneAuth({
    async requestCode(phoneE164) {
      const auth = await getAuthInstance();
      const { RecaptchaVerifier, signInWithPhoneNumber } = await import('@firebase/auth');
      const verifier = new RecaptchaVerifier(auth, recaptchaContainerId, { size: 'invisible' });
      try {
        const result = await signInWithPhoneNumber(auth, phoneE164, verifier);
        return { confirm: async (code: string) => (await result.confirm(code)).user };
      } finally {
        // A verifier is single use; clear it so the next request (resend) builds a new one.
        verifier.clear();
      }
    },
    async currentUser() {
      const auth = await getAuthInstance();
      await auth.authStateReady();
      return auth.currentUser;
    },
    async signOut() {
      const auth = await getAuthInstance();
      await auth.signOut();
    },
  });
}
