import { type Paise, toNonNegativePaise } from '../domain/money.ts';
import type { HouseholdRecord, HouseholdStore } from '../repositories/householdRepository.ts';
import { assertE164, ServiceError } from './memberService.ts';

export interface CreateHouseholdInput {
  institutionId: string;
  actorUserId: string;
  headName: string;
  lane: string;
  houseOrLandmark: string;
  phoneE164?: string | null;
  pledgePaise?: number | null;
  welfareFlag?: boolean;
}

export interface UpdateHouseholdInput {
  institutionId: string;
  actorUserId: string;
  householdId: string;
  expectedVersion: number;
  headName?: string;
  lane?: string;
  houseOrLandmark?: string;
  phoneE164?: string | null;
  pledgePaise?: number | null;
  welfareFlag?: boolean;
}

function requireNonEmpty(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new ServiceError('VALIDATION_FAILED', 400, `${field} is required`);
  }
  return value.trim();
}

function parseOptionalPledge(value: unknown): Paise | null {
  if (value === undefined || value === null) {
    return null;
  }
  try {
    return toNonNegativePaise(value);
  } catch {
    throw new ServiceError('INVALID_MONEY', 400, 'pledgePaise must be a non-negative integer');
  }
}

/**
 * Creates a household in the institution and writes an audit_event (SSOT H-1..H-2, ADR-0006).
 */
export async function createHousehold(store: HouseholdStore, input: CreateHouseholdInput): Promise<HouseholdRecord> {
  const headName = requireNonEmpty(input.headName, 'headName');
  const lane = requireNonEmpty(input.lane, 'lane');
  const houseOrLandmark = requireNonEmpty(input.houseOrLandmark, 'houseOrLandmark');
  const phoneE164 = input.phoneE164 ? assertE164(input.phoneE164) : null;
  const pledgePaise = parseOptionalPledge(input.pledgePaise);

  const created = await store.create({
    institutionId: input.institutionId,
    headName,
    lane,
    houseOrLandmark,
    phoneE164,
    pledgePaise,
    welfareFlag: Boolean(input.welfareFlag),
  });

  await store.appendAudit({
    institutionId: input.institutionId,
    actorUserId: input.actorUserId,
    action: 'household.create',
    entityType: 'household',
    entityId: created.id,
    metadata: { lane: created.lane, version: created.version },
  });

  return created;
}

/**
 * Updates a household with optimistic version check (ADR-0006, ADR-0008).
 */
export async function updateHousehold(store: HouseholdStore, input: UpdateHouseholdInput): Promise<HouseholdRecord> {
  if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
    throw new ServiceError('VALIDATION_FAILED', 400, 'expectedVersion must be a positive integer');
  }

  const patch: Partial<Omit<HouseholdRecord, 'id' | 'institutionId' | 'version'>> = {};
  if (input.headName !== undefined) patch.headName = requireNonEmpty(input.headName, 'headName');
  if (input.lane !== undefined) patch.lane = requireNonEmpty(input.lane, 'lane');
  if (input.houseOrLandmark !== undefined) {
    patch.houseOrLandmark = requireNonEmpty(input.houseOrLandmark, 'houseOrLandmark');
  }
  if (input.phoneE164 !== undefined) {
    patch.phoneE164 = input.phoneE164 ? assertE164(input.phoneE164) : null;
  }
  if (input.pledgePaise !== undefined) {
    patch.pledgePaise = parseOptionalPledge(input.pledgePaise);
  }
  if (input.welfareFlag !== undefined) {
    patch.welfareFlag = Boolean(input.welfareFlag);
  }

  const result = await store.update(input.institutionId, input.householdId, input.expectedVersion, patch);
  if (result === 'not_found') {
    throw new ServiceError('HOUSEHOLD_NOT_FOUND', 404, 'Household not found');
  }
  if (result === 'conflict') {
    throw new ServiceError('VERSION_CONFLICT', 409, 'Household has a newer version');
  }

  await store.appendAudit({
    institutionId: input.institutionId,
    actorUserId: input.actorUserId,
    action: 'household.update',
    entityType: 'household',
    entityId: result.id,
    metadata: { version: result.version },
  });

  return result;
}

/**
 * Deactivates a household without deleting it (SSOT H-3).
 */
export async function deactivateHousehold(
  store: HouseholdStore,
  input: { institutionId: string; actorUserId: string; householdId: string; expectedVersion: number },
): Promise<HouseholdRecord> {
  if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
    throw new ServiceError('VALIDATION_FAILED', 400, 'expectedVersion must be a positive integer');
  }

  const result = await store.update(input.institutionId, input.householdId, input.expectedVersion, { active: false });
  if (result === 'not_found') {
    throw new ServiceError('HOUSEHOLD_NOT_FOUND', 404, 'Household not found');
  }
  if (result === 'conflict') {
    throw new ServiceError('VERSION_CONFLICT', 409, 'Household has a newer version');
  }

  await store.appendAudit({
    institutionId: input.institutionId,
    actorUserId: input.actorUserId,
    action: 'household.deactivate',
    entityType: 'household',
    entityId: result.id,
    metadata: { version: result.version },
  });

  return result;
}
