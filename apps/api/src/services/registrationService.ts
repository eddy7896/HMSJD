import type { InstitutionRecord, MemberStore } from '../repositories/memberRepository.ts';
import type { MembershipRecord } from '../plugins/authGuard.ts';
import { ServiceError } from './serviceError.ts';

const CONTROL = /[\u0000-\u001f\u007f]/;

/**
 * A signed-in person registers a masjid. It starts pending and the person becomes its president.
 */
export async function registerMasjid(
  store: MemberStore,
  input: { name: string; town: string; firebaseUid: string; phoneE164: string },
): Promise<{ institution: InstitutionRecord; membership: MembershipRecord }> {
  const name = input.name.trim();
  const town = input.town.trim();
  if (name.length < 3 || name.length > 80 || CONTROL.test(name)) {
    throw new ServiceError('INVALID_NAME', 400, 'Masjid name must be 3 to 80 characters');
  }
  if (town.length < 2 || town.length > 60 || CONTROL.test(town)) {
    throw new ServiceError('INVALID_TOWN', 400, 'Town must be 2 to 60 characters');
  }
  return store.registerInstitution({ name, town, firebaseUid: input.firebaseUid, phoneE164: input.phoneE164 });
}
