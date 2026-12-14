import type { Paise } from '../domain/money.ts';
import { toPaise } from '../domain/money.ts';
import type { AuditRecord } from './memberRepository.ts';

/** ₹5,000: at or below this a voucher needs one approval, above it two (SSOT V-3). */
export const DEFAULT_VOUCHER_THRESHOLD_PAISE = toPaise(500_000);

export interface InstitutionSettings {
  institutionId: string;
  /** Shifts every Hijri date by this many days to match local moon sighting (SSOT L-2). */
  hijriAdjustDays: -1 | 0 | 1;
  voucherThresholdPaise: Paise;
}

export interface SettingsStore {
  /** Returns the saved settings, or the defaults when none were saved. */
  get(institutionId: string): Promise<InstitutionSettings>;
  save(
    institutionId: string,
    actorUserId: string,
    patch: Partial<Pick<InstitutionSettings, 'hijriAdjustDays' | 'voucherThresholdPaise'>>,
  ): Promise<InstitutionSettings>;
  appendAudit(event: AuditRecord): Promise<void>;
}

export function defaultSettings(institutionId: string): InstitutionSettings {
  return { institutionId, hijriAdjustDays: 0, voucherThresholdPaise: DEFAULT_VOUCHER_THRESHOLD_PAISE };
}

export class InMemorySettingsStore implements SettingsStore {
  readonly settings = new Map<string, InstitutionSettings>();
  readonly audits: AuditRecord[] = [];

  async get(institutionId: string): Promise<InstitutionSettings> {
    return { ...(this.settings.get(institutionId) ?? defaultSettings(institutionId)) };
  }

  async save(
    institutionId: string,
    _actorUserId: string,
    patch: Partial<Pick<InstitutionSettings, 'hijriAdjustDays' | 'voucherThresholdPaise'>>,
  ): Promise<InstitutionSettings> {
    const next = { ...(await this.get(institutionId)), ...patch };
    this.settings.set(institutionId, next);
    return { ...next };
  }

  async appendAudit(event: AuditRecord): Promise<void> {
    this.audits.push(event);
  }
}
