export const APP_TITLE = 'Hamari Masjid — Staff';

/**
 * Returns the staff web app shell title.
 */
export function getAppTitle(): string {
  return APP_TITLE;
}

/** API address; set VITE_API_BASE_URL in the environment. Local default matches the local stack. */
export const API_BASE_URL: string = import.meta.env?.VITE_API_BASE_URL ?? 'http://127.0.0.1:3001';

/** Address of the public page; set VITE_PUBLIC_WEB_URL. It is what the report's QR code points to. */
export const PUBLIC_WEB_BASE_URL: string = import.meta.env?.VITE_PUBLIC_WEB_URL ?? 'http://127.0.0.1:3000';

/**
 * Firebase web settings for phone sign-in (ADR-0002). All four must be set, otherwise there is no real sign-in
 * (a development build then shows the dev sign-in form). These are public identifiers, not secrets.
 */
const env = import.meta.env;
export const FIREBASE_CONFIG: {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  emulatorUrl?: string;
} | null =
  env?.VITE_FIREBASE_API_KEY &&
  env?.VITE_FIREBASE_AUTH_DOMAIN &&
  env?.VITE_FIREBASE_PROJECT_ID &&
  env?.VITE_FIREBASE_APP_ID
    ? {
        apiKey: env.VITE_FIREBASE_API_KEY,
        authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
        projectId: env.VITE_FIREBASE_PROJECT_ID,
        appId: env.VITE_FIREBASE_APP_ID,
        // The emulator is for development builds only; a production build never connects to it.
        ...(env.DEV && env.VITE_FIREBASE_AUTH_EMULATOR_URL ? { emulatorUrl: env.VITE_FIREBASE_AUTH_EMULATOR_URL } : {}),
      }
    : null;

/**
 * Address people open from an invite message. Set VITE_APP_URL to the staff app's own address; without it the
 * address this page is served from is used (so nothing real is ever hard-coded here).
 */
export function resolveAppUrl(configured: string | undefined, origin: string): string {
  return configured?.trim() || origin;
}
export const APP_URL: string = resolveAppUrl(
  import.meta.env?.VITE_APP_URL,
  typeof window !== 'undefined' ? window.location.origin : '',
);
