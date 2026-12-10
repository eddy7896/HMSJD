import { randomUUID } from 'node:crypto';
import type { Paise } from '../domain/money.ts';
import type { AuditRecord } from './memberRepository.ts';

export interface HouseholdRecord {
  id: string;
  institutionId: string;
  headName: string;
  lane: string;
  houseOrLandmark: string;
  phoneE164: string | null;
  pledgePaise: Paise | null;
  welfareFlag: boolean;
  active: boolean;
  version: number;
}

export interface HouseholdStore {
  listByInstitution(institutionId: string, lane?: string): Promise<HouseholdRecord[]>;
  findById(institutionId: string, householdId: string): Promise<HouseholdRecord | null>;
  create(input: Omit<HouseholdRecord, 'id' | 'active' | 'version'>): Promise<HouseholdRecord>;
  update(
    institutionId: string,
    householdId: string,
    expectedVersion: number,
    patch: Partial<Omit<HouseholdRecord, 'id' | 'institutionId' | 'version'>>,
  ): Promise<HouseholdRecord | 'conflict' | 'not_found'>;
  appendAudit(event: AuditRecord): Promise<void>;
}

/**
 * In-memory HouseholdStore for isolated unit and route tests.
 */
export class InMemoryHouseholdStore implements HouseholdStore {
  readonly households = new Map<string, HouseholdRecord>();
  readonly audits: AuditRecord[] = [];

  async listByInstitution(institutionId: string, lane?: string): Promise<HouseholdRecord[]> {
    const out: HouseholdRecord[] = [];
    for (const row of this.households.values()) {
      if (row.institutionId !== institutionId) continue;
      if (lane !== undefined && row.lane !== lane) continue;
      out.push({ ...row });
    }
    return out;
  }

  async findById(institutionId: string, householdId: string): Promise<HouseholdRecord | null> {
    const row = this.households.get(householdId);
    if (!row || row.institutionId !== institutionId) {
      return null;
    }
    return { ...row };
  }

  async create(input: Omit<HouseholdRecord, 'id' | 'active' | 'version'>): Promise<HouseholdRecord> {
    const record: HouseholdRecord = {
      ...input,
      id: randomUUID(),
      active: true,
      version: 1,
    };
    this.households.set(record.id, record);
    return { ...record };
  }

  async update(
    institutionId: string,
    householdId: string,
    expectedVersion: number,
    patch: Partial<Omit<HouseholdRecord, 'id' | 'institutionId' | 'version'>>,
  ): Promise<HouseholdRecord | 'conflict' | 'not_found'> {
    const existing = this.households.get(householdId);
    if (!existing || existing.institutionId !== institutionId) {
      return 'not_found';
    }
    if (existing.version !== expectedVersion) {
      return 'conflict';
    }
    const updated: HouseholdRecord = {
      ...existing,
      ...patch,
      version: existing.version + 1,
    };
    this.households.set(householdId, updated);
    return { ...updated };
  }

  async appendAudit(event: AuditRecord): Promise<void> {
    this.audits.push(event);
  }
}
