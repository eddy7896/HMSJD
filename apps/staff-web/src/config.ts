export const APP_TITLE = 'Hamari Masjid — Staff';

/**
 * Returns the staff web app shell title.
 */
export function getAppTitle(): string {
  return APP_TITLE;
}

/** API address; set VITE_API_BASE_URL in the environment. Local default matches the local stack. */
export const API_BASE_URL: string = import.meta.env?.VITE_API_BASE_URL ?? 'http://127.0.0.1:3000';

/**
 * Sign-in token slot. Real sign-in (Firebase) is not built yet, so this is empty and sync stays waiting.
 */
export async function getIdToken(): Promise<string | null> {
  return sessionStorage.getItem('hmsjd_id_token');
}
