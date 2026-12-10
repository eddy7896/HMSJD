/**
 * Integer paise money type and arithmetic per ADR-0007 (no floating point).
 */

export type Paise = number & { readonly __brand: 'Paise' };

/**
 * Validates that a value is a safe integer representing paise.
 */
export function toPaise(value: unknown): Paise {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new RangeError('Money must be a safe integer in paise');
  }
  return value as Paise;
}

/**
 * Validates that a value is a non-negative safe integer in paise.
 */
export function toNonNegativePaise(value: unknown): Paise {
  const paise = toPaise(value);
  if (paise < 0) {
    throw new RangeError('Money must be non-negative paise');
  }
  return paise;
}

/**
 * Adds two Paise amounts using safe integer checks.
 */
export function addPaise(a: Paise, b: Paise): Paise {
  return toPaise(a + b);
}

/**
 * Subtracts two Paise amounts using safe integer checks.
 */
export function subtractPaise(a: Paise, b: Paise): Paise {
  return toPaise(a - b);
}
