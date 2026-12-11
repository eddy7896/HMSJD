/**
 * Cash count entry (P2-1, SSOT C-1/C-2). The total is derived from denominations; the server recomputes it.
 */

/** Indian note and coin denominations in paise, largest first. */
export const DENOMINATIONS_PAISE: readonly number[] = [200000, 50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100];

export type CashSourceKind = 'jummah' | 'golak';

export interface CashCountInput {
  fundCode: string;
  sourceKind: CashSourceKind;
  recorderName: string;
  witness1Name: string;
  witness2Name: string;
  businessDate: string;
  counts: Record<number, number>;
}

export type CashCountPayload = {
  fundCode: string;
  sourceKind: CashSourceKind;
  recorderName: string;
  witness1Name: string;
  witness2Name: string;
  businessDate: string;
  denominations: Array<{ denominationPaise: number; count: number }>;
};

export type CashCountResult =
  | { ok: true; payload: CashCountPayload }
  | { ok: false; code: 'WITNESSES_REQUIRED' | 'WITNESSES_NOT_DISTINCT' | 'INVALID_COUNT' | 'NO_CASH' };

export function totalPaise(counts: Record<number, number>): number {
  let total = 0;
  for (const [denom, count] of Object.entries(counts)) {
    total += Number(denom) * count;
  }
  return total;
}

export function buildCashCountPayload(input: CashCountInput): CashCountResult {
  const recorder = input.recorderName.trim();
  const w1 = input.witness1Name.trim();
  const w2 = input.witness2Name.trim();
  if (!recorder || !w1 || !w2) return { ok: false, code: 'WITNESSES_REQUIRED' };
  if (new Set([recorder, w1, w2].map((n) => n.toLowerCase())).size !== 3) {
    return { ok: false, code: 'WITNESSES_NOT_DISTINCT' };
  }

  const denominations: CashCountPayload['denominations'] = [];
  for (const [denom, count] of Object.entries(input.counts)) {
    if (!Number.isInteger(count) || count < 0) return { ok: false, code: 'INVALID_COUNT' };
    if (count > 0) denominations.push({ denominationPaise: Number(denom), count });
  }
  if (denominations.length === 0) return { ok: false, code: 'NO_CASH' };
  denominations.sort((a, b) => b.denominationPaise - a.denominationPaise);

  return {
    ok: true,
    payload: {
      fundCode: input.fundCode,
      sourceKind: input.sourceKind,
      recorderName: recorder,
      witness1Name: w1,
      witness2Name: w2,
      businessDate: input.businessDate,
      denominations,
    },
  };
}
