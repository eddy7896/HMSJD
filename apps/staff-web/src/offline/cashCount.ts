/**
 * Cash count entry (P2-1, SSOT C-1/C-2). The total is derived from denominations; the server recomputes it.
 */
import type { Session } from './session.ts';
import { authedCall, type VoucherCallResult } from './voucher.ts';

/** Indian note and coin denominations in paise, largest first. */
export const DENOMINATIONS_PAISE: readonly number[] = [200000, 50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100];

export type CashSourceKind = 'jummah' | 'golak';

/** One on-screen signature: strokes of [x, y] points, each 0 to 1000 (same shape the API stores). */
export type SignatureStrokes = Array<Array<[number, number]>>;
export interface WitnessSignatures {
  witness1: SignatureStrokes | null;
  witness2: SignatureStrokes | null;
}

export interface CashCountInput {
  fundCode: string;
  sourceKind: CashSourceKind;
  recorderName: string;
  witness1Name: string;
  witness2Name: string;
  businessDate: string;
  counts: Record<number, number>;
  /** For a witness without an account: their signature drawn on screen (SSOT C-2). */
  witnessSignatures?: WitnessSignatures;
}

export type CashCountPayload = {
  fundCode: string;
  sourceKind: CashSourceKind;
  recorderName: string;
  witness1Name: string;
  witness2Name: string;
  businessDate: string;
  denominations: Array<{ denominationPaise: number; count: number }>;
  witnessSignatures?: WitnessSignatures;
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
      ...(input.witnessSignatures && (input.witnessSignatures.witness1 || input.witnessSignatures.witness2)
        ? { witnessSignatures: input.witnessSignatures }
        : {}),
    },
  };
}

const MAX_POINTS_PER_STROKE = 400;
const MAX_STROKES = 40;

/**
 * Turns the points a finger drew (pixels inside a box of the given size) into the small stroke shape the
 * server stores: coordinates scaled to 0 to 1000, long strokes thinned, limits respected. Returns null when
 * nothing was drawn.
 */
export function normalizeStrokes(
  strokes: Array<Array<{ x: number; y: number }>>,
  width: number,
  height: number,
): SignatureStrokes | null {
  if (!(width > 0) || !(height > 0)) return null;
  const out: SignatureStrokes = [];
  for (const stroke of strokes.slice(0, MAX_STROKES)) {
    if (stroke.length === 0) continue;
    const step = Math.max(1, Math.ceil(stroke.length / MAX_POINTS_PER_STROKE));
    const points: Array<[number, number]> = [];
    for (let i = 0; i < stroke.length; i += step) {
      const clamp = (v: number) => Math.min(1000, Math.max(0, Math.round(v)));
      points.push([clamp((stroke[i].x / width) * 1000), clamp((stroke[i].y / height) * 1000)]);
    }
    out.push(points);
  }
  return out.length > 0 ? out : null;
}

/** SVG path text for stroke data, so a saved signature can be shown without any image. */
export function strokesToPath(strokes: SignatureStrokes): string {
  return strokes.map((stroke) => stroke.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x} ${y}`).join(' ')).join(' ');
}

/** A saved cash count as the history shows it. */
export interface CashCountView {
  id: string;
  fundCode: string;
  sourceKind: CashSourceKind;
  totalPaise: number;
  recorderName: string;
  witness1Name: string;
  witness2Name: string;
  businessDate: string;
  witnessSignatures: WitnessSignatures | null;
}

/** Past cash counts, newest first. Only roles that may see names get them; the server decides. */
export async function listCashCounts(
  baseUrl: string,
  session: Session,
  fetchImpl: typeof fetch = fetch,
): Promise<VoucherCallResult<{ cashCounts: CashCountView[] }>> {
  const r = await authedCall(baseUrl, session, '/api/v1/cash-counts', { method: 'GET' }, fetchImpl);
  return r.ok ? { ok: true, cashCounts: (r.body.cashCounts as CashCountView[]) ?? [] } : r;
}
