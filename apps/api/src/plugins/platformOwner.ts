/**
 * The platform owner is the one person (or few people) who verifies masjids. They are named only by
 * their verified phone numbers in PLATFORM_OWNER_PHONES (comma separated, E.164). Empty or unset means
 * nobody is an owner (deny by default). The numbers are never logged.
 */
export function parsePlatformOwnerPhones(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
}

/** True only when the verified phone is exactly one of the owner phones. */
export function isPlatformOwner(phoneNumber: string | undefined, ownerPhones: readonly string[]): boolean {
  if (!phoneNumber) return false;
  return ownerPhones.includes(phoneNumber);
}
