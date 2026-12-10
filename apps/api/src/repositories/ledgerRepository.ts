import { randomUUID } from 'node:crypto';
import { addPaise, type Paise, toPaise } from '../domain/money.ts';
import type { AuditRecord } from './memberRepository.ts';

export const FUND_DEFINITIONS = [
  { code: 'general', restricted: false },
  { code: 'property_income', restricted: false },
  { code: 'capital', restricted: true },
  { code: 'zakat', restricted: true },
  { code: 'sadaqat', restricted: true },
  { code: 'fitr', restricted: true },
  { code: 'imdad', restricted: true },
] as const;

export type FundCode = (typeof FUND_DEFINITIONS)[number]['code'];
export type LedgerEntryKind = 'chanda' | 'cash_count' | 'voucher' | 'transfer_in' | 'transfer_out' | 'reversal';

export interface FundRecord {
  id: string;
  institutionId: string;
  code: FundCode;
  restricted: boolean;
  openingBalancePaise: Paise | null;
  openingBalanceSetAt: string | null;
}

export interface LedgerEntryRecord {
  id: string;
  institutionId: string;
  fundId: string;
  entryKind: LedgerEntryKind;
  amountPaise: Paise;
  householdId: string | null;
  beneficiaryName: string | null;
  reason: string | null;
  reversesEntryId: string | null;
  clientEventId: string | null;
  businessDate: string;
  recordedAtClient: string | null;
  receivedAt: string;
  receiptNumber: string | null;
  createdByUserId: string;
}

export interface IdempotencyRecord {
  institutionId: string;
  key: string;
  requestHash: string;
  statusCode: number;
  responseBody: unknown;
}

export interface LedgerStore {
  ensureFunds(institutionId: string): Promise<FundRecord[]>;
  findFundByCode(institutionId: string, code: FundCode): Promise<FundRecord | null>;
  findFundById(institutionId: string, fundId: string): Promise<FundRecord | null>;
  setOpeningBalance(institutionId: string, fundId: string, amountPaise: Paise, setAt: string): Promise<FundRecord>;
  getFundBalance(institutionId: string, fundId: string): Promise<Paise>;
  findEntryById(institutionId: string, entryId: string): Promise<LedgerEntryRecord | null>;
  findEntryByClientEventId(institutionId: string, clientEventId: string): Promise<LedgerEntryRecord | null>;
  hasReversalForEntry(institutionId: string, entryId: string): Promise<boolean>;
  nextReceiptNumber(institutionId: string, businessDate: string): Promise<string>;
  insertLedgerEntry(entry: Omit<LedgerEntryRecord, 'id' | 'receivedAt'>): Promise<LedgerEntryRecord>;
  listLedgerEntries(institutionId: string, fundId?: string): Promise<LedgerEntryRecord[]>;
  findIdempotency(institutionId: string, key: string): Promise<IdempotencyRecord | null>;
  saveIdempotency(record: IdempotencyRecord): Promise<void>;
  appendAudit(event: AuditRecord): Promise<void>;
}

/**
 * In-memory LedgerStore for isolated unit and route tests.
 */
export class InMemoryLedgerStore implements LedgerStore {
  readonly funds = new Map<string, FundRecord>();
  readonly entries: LedgerEntryRecord[] = [];
  readonly idempotency = new Map<string, IdempotencyRecord>();
  readonly audits: AuditRecord[] = [];
  private receiptSeq = 0;

  async ensureFunds(institutionId: string): Promise<FundRecord[]> {
    const existing = [...this.funds.values()].filter((f) => f.institutionId === institutionId);
    if (existing.length === FUND_DEFINITIONS.length) {
      return existing.map((f) => ({ ...f }));
    }
    for (const def of FUND_DEFINITIONS) {
      if (!existing.some((f) => f.code === def.code)) {
        const created: FundRecord = {
          id: randomUUID(),
          institutionId,
          code: def.code,
          restricted: def.restricted,
          openingBalancePaise: null,
          openingBalanceSetAt: null,
        };
        this.funds.set(created.id, created);
      }
    }
    return [...this.funds.values()].filter((f) => f.institutionId === institutionId).map((f) => ({ ...f }));
  }

  async findFundByCode(institutionId: string, code: FundCode): Promise<FundRecord | null> {
    await this.ensureFunds(institutionId);
    for (const f of this.funds.values()) {
      if (f.institutionId === institutionId && f.code === code) {
        return { ...f };
      }
    }
    return null;
  }

  async findFundById(institutionId: string, fundId: string): Promise<FundRecord | null> {
    const f = this.funds.get(fundId);
    if (!f || f.institutionId !== institutionId) {
      return null;
    }
    return { ...f };
  }

  async setOpeningBalance(
    institutionId: string,
    fundId: string,
    amountPaise: Paise,
    setAt: string,
  ): Promise<FundRecord> {
    const f = this.funds.get(fundId);
    if (!f || f.institutionId !== institutionId) {
      throw new Error('Fund not found');
    }
    f.openingBalancePaise = amountPaise;
    f.openingBalanceSetAt = setAt;
    return { ...f };
  }

  async getFundBalance(institutionId: string, fundId: string): Promise<Paise> {
    const fund = this.funds.get(fundId);
    let total = fund?.openingBalancePaise ?? toPaise(0);
    for (const e of this.entries) {
      if (e.institutionId === institutionId && e.fundId === fundId) {
        total = addPaise(total, e.amountPaise);
      }
    }
    return total;
  }

  async findEntryById(institutionId: string, entryId: string): Promise<LedgerEntryRecord | null> {
    const found = this.entries.find((e) => e.institutionId === institutionId && e.id === entryId);
    return found ? { ...found } : null;
  }

  async findEntryByClientEventId(institutionId: string, clientEventId: string): Promise<LedgerEntryRecord | null> {
    const found = this.entries.find((e) => e.institutionId === institutionId && e.clientEventId === clientEventId);
    return found ? { ...found } : null;
  }

  async hasReversalForEntry(institutionId: string, entryId: string): Promise<boolean> {
    return this.entries.some((e) => e.institutionId === institutionId && e.reversesEntryId === entryId);
  }

  async nextReceiptNumber(_institutionId: string, businessDate: string): Promise<string> {
    this.receiptSeq += 1;
    const ym = businessDate.slice(0, 7).replace('-', '');
    return `HMSJD-${ym}-${String(this.receiptSeq).padStart(4, '0')}`;
  }

  async insertLedgerEntry(entry: Omit<LedgerEntryRecord, 'id' | 'receivedAt'>): Promise<LedgerEntryRecord> {
    const created: LedgerEntryRecord = {
      ...entry,
      id: randomUUID(),
      receivedAt: new Date().toISOString(),
    };
    this.entries.push(created);
    return { ...created };
  }

  async listLedgerEntries(institutionId: string, fundId?: string): Promise<LedgerEntryRecord[]> {
    return this.entries
      .filter((e) => e.institutionId === institutionId && (!fundId || e.fundId === fundId))
      .map((e) => ({ ...e }));
  }

  async findIdempotency(institutionId: string, key: string): Promise<IdempotencyRecord | null> {
    return this.idempotency.get(`${institutionId}:${key}`) ?? null;
  }

  async saveIdempotency(record: IdempotencyRecord): Promise<void> {
    this.idempotency.set(`${record.institutionId}:${record.key}`, record);
  }

  async appendAudit(event: AuditRecord): Promise<void> {
    this.audits.push(event);
  }
}
