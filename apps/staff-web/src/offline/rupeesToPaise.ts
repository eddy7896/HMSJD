/**
 * Parses an INR rupee string (e.g. "500" or "500.50") into integer paise without floating-point math.
 */
export function parseRupeesToPaise(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) {
    return null;
  }
  const [wholeStr, fracStr = ''] = trimmed.split('.');
  const whole = Number.parseInt(wholeStr, 10);
  const paisePart = Number.parseInt(fracStr.padEnd(2, '0'), 10);
  const total = whole * 100 + paisePart;
  return Number.isSafeInteger(total) && total > 0 ? total : null;
}
