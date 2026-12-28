/**
 * The platform owner is the one person (or few people) who verifies masjids. They are named only by
 * their verified phone numbers in PLATFORM_OWNER_PHONES (comma separated, E.164). Empty or unset means
 * nobody is an owner (deny by default). The numbers are never logged.
 */
const E164_RE = /^\+[1-9]\d{6,14}$/;

/**
 * Trims each entry, drops blanks and checks the rest are strict E.164. A bad entry stops start-up; the
 * error names its position (1-based, blanks counted) and never the value (CODE-5).
 */
export function normalizeOwnerPhones(entries: readonly string[]): string[] {
  const phones: string[] = [];
  entries.forEach((raw, index) => {
    const phone = raw.trim();
    if (!phone) return;
    if (!E164_RE.test(phone)) {
      throw new Error(
        `PLATFORM_OWNER_PHONES entry ${index + 1} is not an E.164 phone number (like +91 and 10 digits, no spaces).`,
      );
    }
    phones.push(phone);
  });
  return phones;
}

/** Reads PLATFORM_OWNER_PHONES: comma separated; unset or empty means nobody. Throws on a bad entry. */
export function parsePlatformOwnerPhones(value: string | undefined): string[] {
  if (!value) return [];
  return normalizeOwnerPhones(value.split(','));
}

/**
 * Refuses a configuration where anyone could become the owner: with test tokens on, a caller can claim any
 * phone, so owner phones and test tokens can never be on together (whatever NODE_ENV says).
 */
export function assertPlatformOwnerConfig(ownerPhones: readonly string[], allowTestTokens: boolean): void {
  if (ownerPhones.length > 0 && allowTestTokens) {
    throw new Error(
      'PLATFORM_OWNER_PHONES is set while test tokens are allowed (ALLOW_TEST_TOKENS): anyone could claim an owner phone. Turn one of them off.',
    );
  }
}

/** True only when the verified phone is exactly one of the owner phones. */
export function isPlatformOwner(phoneNumber: string | undefined, ownerPhones: readonly string[]): boolean {
  if (!phoneNumber) return false;
  return ownerPhones.includes(phoneNumber);
}
