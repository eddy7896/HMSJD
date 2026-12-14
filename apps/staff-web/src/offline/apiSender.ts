/**
 * Sync sender: posts queued items to the API (ADR-0008). Each item's clientEventId is its
 * idempotency key, so a retry after a lost reply records once and is never dropped.
 */
import type { PhotoVault } from './photoVault.ts';
import type { QueueItem, QueueKind, SyncSendResult, SyncSender } from './syncQueue.ts';

export interface ApiSenderOptions {
  baseUrl: string;
  /** Returns the current sign-in token, or null when signed out. */
  getToken: () => Promise<string | null>;
  fetchImpl?: typeof fetch;
  /** Photos waiting on the phone, and the PIN that unlocks them (null while the app is locked). */
  vault?: PhotoVault;
  getPin?: () => string | null;
}

const ROUTES: Record<QueueKind, string> = {
  household_create: '/api/v1/households',
  chanda_record: '/api/v1/ledger/entries',
  cash_count: '/api/v1/cash-counts',
  voucher_create: '/api/v1/vouchers',
};

type Outcome = { ok: true; body: Record<string, unknown> } | Extract<SyncSendResult, { ok: false }>;

async function classify(response: Response): Promise<Outcome> {
  if (response.ok) {
    let body: Record<string, unknown> = {};
    try {
      body = (await response.json()) as Record<string, unknown>;
    } catch {
      // empty body is fine
    }
    return { ok: true, body };
  }
  if (response.status >= 500 || response.status === 429 || response.status === 401) {
    return { ok: false, retryable: true, reason: `HTTP_${response.status}` };
  }
  let code = `HTTP_${response.status}`;
  try {
    const envelope = (await response.json()) as { code?: unknown };
    if (typeof envelope.code === 'string') code = envelope.code;
  } catch {
    // keep the HTTP status as the reason
  }
  return { ok: false, retryable: false, reason: code };
}

export function createApiSender(options: ApiSenderOptions): SyncSender {
  const doFetch = options.fetchImpl ?? fetch;

  async function post(path: string, headers: Record<string, string>, body: BodyInit): Promise<Outcome> {
    try {
      return await classify(await doFetch(`${options.baseUrl}${path}`, { method: 'POST', headers, body }));
    } catch {
      return { ok: false, retryable: true, reason: 'NETWORK' };
    }
  }

  return async (item: QueueItem) => {
    const token = await options.getToken();
    if (!token) return { ok: false, retryable: true, reason: 'SIGNED_OUT' };
    const common = {
      Authorization: `Bearer ${token}`,
      'x-institution-id': item.institutionId,
    };

    // Keys starting with "local" are for the receipt on this phone only and are never sent.
    const sendable = Object.fromEntries(Object.entries(item.payload).filter(([key]) => !key.startsWith('local')));
    let payload: Record<string, unknown> =
      item.kind === 'chanda_record' ? { ...sendable, clientEventId: item.clientEventId } : sendable;

    // A voucher captured offline carries its photo on the phone: upload it first (same key on every retry, so
    // it is stored once), then send the voucher with the reference the server returns.
    const localPhotoId =
      item.kind === 'voucher_create' ? (item.payload.billPhotoLocalId as string | undefined) : undefined;
    if (localPhotoId) {
      const pin = options.getPin?.() ?? null;
      if (!options.vault || !pin) return { ok: false, retryable: true, reason: 'LOCKED' };
      let photo: Awaited<ReturnType<PhotoVault['get']>>;
      try {
        photo = await options.vault.get(localPhotoId, pin);
      } catch {
        return { ok: false, retryable: true, reason: 'LOCKED' };
      }
      if (!photo) return { ok: false, retryable: false, reason: 'PHOTO_MISSING' };
      const up = await post(
        '/api/v1/bill-photos',
        { ...common, 'content-type': photo.contentType, 'Idempotency-Key': `photo-${localPhotoId}` },
        photo.bytes as unknown as BodyInit,
      );
      if (!up.ok) return up;
      const ref = (up.body.billPhoto as { ref?: unknown } | undefined)?.ref;
      if (typeof ref !== 'string') return { ok: false, retryable: true, reason: 'BAD_PHOTO_REPLY' };
      const { billPhotoLocalId: _drop, ...rest } = item.payload;
      payload = { ...rest, billPhotoRef: ref };
    }

    const result = await post(
      ROUTES[item.kind],
      { ...common, 'content-type': 'application/json', 'Idempotency-Key': item.clientEventId },
      JSON.stringify(payload),
    );
    if (!result.ok) return result;
    if (localPhotoId) await options.vault?.remove(localPhotoId);
    const receiptNumber = (result.body.entry as { receiptNumber?: unknown } | undefined)?.receiptNumber;
    return typeof receiptNumber === 'string' && receiptNumber ? { ok: true, receiptNumber } : { ok: true };
  };
}
