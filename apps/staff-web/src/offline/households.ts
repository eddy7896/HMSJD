/**
 * Households the chanda form can pick from. The list comes from the server (only synced households have an id
 * a payment can point at); a household still waiting to send appears after the next send.
 */
import { decryptWithPin, type EncryptedEnvelope, encryptWithPin } from './pinCrypto.ts';
import type { Session } from './session.ts';
import { authedCall, type VoucherCallResult } from './voucher.ts';

export interface HouseholdOption {
  id: string;
  headName: string;
  lane: string;
  houseOrLandmark: string;
}

export async function fetchHouseholds(
  baseUrl: string,
  session: Session,
  fetchImpl: typeof fetch = fetch,
): Promise<VoucherCallResult<{ households: HouseholdOption[] }>> {
  const r = await authedCall(baseUrl, session, '/api/v1/households', { method: 'GET' }, fetchImpl);
  if (!r.ok) return r;
  const raw = (r.body.households as (HouseholdOption & { active?: boolean })[] | undefined) ?? [];
  const households = raw
    .filter((h) => h.active !== false)
    .map(({ id, headName, lane, houseOrLandmark }) => ({ id, headName, lane, houseOrLandmark }))
    .sort((a, b) => a.lane.localeCompare(b.lane) || a.headName.localeCompare(b.headName));
  return { ok: true, households };
}

export function householdLabel(h: HouseholdOption): string {
  return `${h.headName} (${h.lane}, ${h.houseOrLandmark})`;
}

/** Search by name, lane or house: every typed word must appear somewhere, in any case. */
export function filterHouseholds(options: HouseholdOption[], query: string): HouseholdOption[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return options;
  return options.filter((h) => {
    const hay = `${h.headName} ${h.lane} ${h.houseOrLandmark}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** What goes on a chanda entry: the household id for the server, the head's name for the receipt on this phone. */
export function chandaHouseholdFields(
  options: HouseholdOption[],
  selectedId: string,
): { householdId?: string; localReceiptHeadName: string } {
  const h = options.find((o) => o.id === selectedId);
  return h ? { householdId: h.id, localReceiptHeadName: h.headName } : { localReceiptHeadName: 'Household' };
}

/** The last household list is kept on the phone, encrypted with the app PIN like the queue, so the picker works offline. */
const cacheKey = (institutionId: string) => `hmsjd_staff_households_v1_${institutionId}`;

export async function saveHouseholdCache(
  storage: Pick<Storage, 'setItem'>,
  pin: string,
  institutionId: string,
  households: HouseholdOption[],
): Promise<void> {
  if (!pin || !institutionId) return;
  storage.setItem(cacheKey(institutionId), JSON.stringify(await encryptWithPin(pin, households)));
}

export async function loadHouseholdCache(
  storage: Pick<Storage, 'getItem'>,
  pin: string,
  institutionId: string,
): Promise<HouseholdOption[]> {
  const raw = storage.getItem(cacheKey(institutionId));
  if (!raw || !pin) return [];
  try {
    return await decryptWithPin<HouseholdOption[]>(pin, JSON.parse(raw) as EncryptedEnvelope);
  } catch {
    return [];
  }
}
