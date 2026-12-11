import { randomUUID } from 'node:crypto';
import type { Paise } from '../domain/money.ts';
import type { FundCode } from './ledgerRepository.ts';
import type { AuditRecord } from './memberRepository.ts';

export interface PublicFundTotal {
  fundCode: FundCode;
  openingPaise: Paise;
  totalInPaise: Paise;
  totalOutPaise: Paise;
  closingPaise: Paise;
}

export interface PublishedReportSnapshot {
  id: string;
  institutionId: string;
  institutionName: string;
  yearMonth: string;
  revision: number;
  funds: PublicFundTotal[];
  publishedByUserId: string;
  publishedAt: string;
}

export interface ReportStore {
  listSnapshots(institutionId: string, yearMonth: string): Promise<PublishedReportSnapshot[]>;
  insertSnapshot(input: Omit<PublishedReportSnapshot, 'id' | 'publishedAt'>): Promise<PublishedReportSnapshot>;
  appendAudit(event: AuditRecord): Promise<void>;
}

/**
 * In-memory ReportStore for isolated unit and route tests.
 */
export class InMemoryReportStore implements ReportStore {
  readonly snapshots: PublishedReportSnapshot[] = [];
  readonly audits: AuditRecord[] = [];

  async listSnapshots(institutionId: string, yearMonth: string): Promise<PublishedReportSnapshot[]> {
    return this.snapshots
      .filter((s) => s.institutionId === institutionId && s.yearMonth === yearMonth)
      .sort((a, b) => a.revision - b.revision)
      .map((s) => ({ ...s, funds: s.funds.map((f) => ({ ...f })) }));
  }

  async insertSnapshot(input: Omit<PublishedReportSnapshot, 'id' | 'publishedAt'>): Promise<PublishedReportSnapshot> {
    const rec: PublishedReportSnapshot = {
      ...input,
      id: randomUUID(),
      publishedAt: new Date().toISOString(),
    };
    this.snapshots.push(rec);
    return { ...rec, funds: rec.funds.map((f) => ({ ...f })) };
  }

  async appendAudit(event: AuditRecord): Promise<void> {
    this.audits.push(event);
  }
}
