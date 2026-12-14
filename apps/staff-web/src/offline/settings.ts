/**
 * Mosque settings the president can change (SSOT V-4, L-2): the voucher approval threshold and the Hijri day
 * adjustment. Everyone signed in can read them; the server only lets the president write.
 */
import { hasRight } from '@hmsjd/permissions';
import type { Session } from './session.ts';
import { authedCall, type VoucherCallResult } from './voucher.ts';

export interface MosqueSettings {
  hijriAdjustDays: -1 | 0 | 1;
  voucherThresholdPaise: number;
}

export const DEFAULT_SETTINGS: MosqueSettings = { hijriAdjustDays: 0, voucherThresholdPaise: 500_000 };

export async function fetchSettings(
  baseUrl: string,
  session: Session,
  fetchImpl: typeof fetch = fetch,
): Promise<VoucherCallResult<{ settings: MosqueSettings }>> {
  const r = await authedCall(baseUrl, session, '/api/v1/settings', { method: 'GET' }, fetchImpl);
  return r.ok ? { ok: true, settings: r.body.settings as MosqueSettings } : r;
}

export async function saveSettings(
  baseUrl: string,
  session: Session,
  patch: Partial<MosqueSettings>,
  fetchImpl: typeof fetch = fetch,
): Promise<VoucherCallResult<{ settings: MosqueSettings }>> {
  const r = await authedCall(
    baseUrl,
    session,
    '/api/v1/settings',
    { method: 'PUT', body: JSON.stringify(patch) },
    fetchImpl,
  );
  return r.ok ? { ok: true, settings: r.body.settings as MosqueSettings } : r;
}

/** Only the president changes settings; the server enforces it, this hides the form for everyone else. */
export function canChangeSettings(role: string | undefined): boolean {
  return hasRight(role ?? '', 'manage_settings');
}
