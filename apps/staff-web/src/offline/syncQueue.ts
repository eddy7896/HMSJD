/**
 * Offline sync queue scoped per account and institution (ADR-0008, ADR-0020).
 */

export type SyncStatus = 'waiting' | 'synced' | 'needs_attention';
export type QueueKind = 'household_create' | 'chanda_record' | 'cash_count' | 'voucher_create';

export interface QueueItem {
  id: string;
  clientEventId: string;
  accountUid: string;
  institutionId: string;
  kind: QueueKind;
  payload: Record<string, unknown>;
  status: SyncStatus;
  reason?: string;
  /** Set after a chanda entry syncs: the number the server issued (SSOT H-6). */
  receiptNumber?: string;
  createdAt: string;
}

export type SyncSendResult = { ok: true; receiptNumber?: string } | { ok: false; retryable: boolean; reason: string };

export type SyncSender = (item: QueueItem) => Promise<SyncSendResult>;

/**
 * Manages ordered, account-isolated offline entries and sync state transitions.
 */
export class OfflineQueue {
  private items: QueueItem[];

  constructor(initial: QueueItem[] = []) {
    this.items = initial.map((item) => ({ ...item }));
  }

  enqueue(input: {
    accountUid: string;
    institutionId: string;
    kind: QueueKind;
    payload: Record<string, unknown>;
    createdAt?: string;
  }): QueueItem {
    const id = globalThis.crypto.randomUUID();
    const item: QueueItem = {
      id,
      clientEventId: globalThis.crypto.randomUUID(),
      accountUid: input.accountUid,
      institutionId: input.institutionId,
      kind: input.kind,
      payload: input.payload,
      status: 'waiting',
      createdAt: input.createdAt ?? new Date().toISOString(),
    };
    this.items.push(item);
    return { ...item };
  }

  /** Every item of every person and mosque on this phone: what must be stored, so nobody's waiting items are lost. */
  listAll(): QueueItem[] {
    return this.items.map((item) => ({ ...item }));
  }

  listForAccount(accountUid: string, institutionId: string): QueueItem[] {
    return this.items
      .filter((item) => item.accountUid === accountUid && item.institutionId === institutionId)
      .map((item) => ({ ...item }));
  }

  getUnsentSummary(accountUid: string, institutionId: string): { count: number; oldestCreatedAt: string | null } {
    const unsent = this.items.filter(
      (item) =>
        item.accountUid === accountUid &&
        item.institutionId === institutionId &&
        (item.status === 'waiting' || item.status === 'needs_attention'),
    );
    if (unsent.length === 0) {
      return { count: 0, oldestCreatedAt: null };
    }
    const oldest = unsent.reduce((min, cur) => (cur.createdAt < min ? cur.createdAt : min), unsent[0].createdAt);
    return { count: unsent.length, oldestCreatedAt: oldest };
  }

  canSignOutWithoutWarning(accountUid: string, institutionId: string): boolean {
    return this.getUnsentSummary(accountUid, institutionId).count === 0;
  }

  async syncPending(accountUid: string, institutionId: string, sender: SyncSender): Promise<QueueItem[]> {
    const pending = this.items.filter(
      (item) => item.accountUid === accountUid && item.institutionId === institutionId && item.status === 'waiting',
    );

    for (const item of pending) {
      try {
        const result = await sender({ ...item });
        if (result.ok) {
          item.status = 'synced';
          delete item.reason;
          if (result.receiptNumber) item.receiptNumber = result.receiptNumber;
        } else if (!result.retryable) {
          item.status = 'needs_attention';
          item.reason = result.reason;
        }
      } catch {
        // Network failure: keep item in 'waiting' so it is never silently dropped (ADR-0008).
      }
    }

    return this.listForAccount(accountUid, institutionId);
  }
}
