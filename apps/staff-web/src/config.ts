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
