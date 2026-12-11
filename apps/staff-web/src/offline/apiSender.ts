/**
 * Sync sender: posts queued items to the API (ADR-0008). Each item's clientEventId is its
 * idempotency key, so a retry after a lost reply records once and is never dropped.
 */
import type { QueueItem, QueueKind, SyncSender } from './syncQueue.ts';

export interface ApiSenderOptions {
  baseUrl: string;
  /** Returns the current sign-in token, or null when signed out. */
  getToken: () => Promise<string | null>;
  fetchImpl?: typeof fetch;
}

const ROUTES: Record<QueueKind, string> = {
  household_create: '/api/v1/households',
  chanda_record: '/api/v1/ledger/entries',
  cash_count: '/api/v1/cash-counts',
  voucher_create: '/api/v1/vouchers',
};

export function createApiSender(options: ApiSenderOptions): SyncSender {
  const doFetch = options.fetchImpl ?? fetch;
  return async (item: QueueItem) => {
    const token = await options.getToken();
    if (!token) return { ok: false, retryable: true, reason: 'SIGNED_OUT' };

    const body = item.kind === 'chanda_record' ? { ...item.payload, clientEventId: item.clientEventId } : item.payload;
    let response: Response;
    try {
      response = await doFetch(`${options.baseUrl}${ROUTES[item.kind]}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-institution-id': item.institutionId,
          'Idempotency-Key': item.clientEventId,
        },
        body: JSON.stringify(body),
      });
    } catch {
      return { ok: false, retryable: true, reason: 'NETWORK' };
    }

    if (response.ok) return { ok: true };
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
  };
}
