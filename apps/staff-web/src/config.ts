export const APP_TITLE = 'Hamari Masjid — Staff';

/**
 * Returns the staff web app shell title.
 */
export function getAppTitle(): string {
  return APP_TITLE;
}

/** API address; set VITE_API_BASE_URL in the environment. Local default matches the local stack. */
export const API_BASE_URL: string = import.meta.env?.VITE_API_BASE_URL ?? 'http://127.0.0.1:3001';
