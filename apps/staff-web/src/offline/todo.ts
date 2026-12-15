/**
 * The Home screen's "what needs you" cards. The counts come from the server when there is a connection; offline
 * the cards that need the server are skipped and the ones from this phone (waiting, needs attention) still show.
 */
import { canApproveCorrections, listCorrections } from './funds.ts';
import type { Session } from './session.ts';
import { listTransfers } from './transfer.ts';
import { canDecideVouchers, listVouchers } from './voucher.ts';

export interface Todo {
  vouchersAwaiting: number;
  transfersAwaiting: number;
  corrections: number;
}

export interface Can {
  approveVouchers: boolean;
  approveCorrections: boolean;
}

export function whatCanApprove(session: Session | null): Can {
  return {
    approveVouchers: canDecideVouchers(session?.role, session?.canApproveVouchers),
    approveCorrections: canApproveCorrections(session?.role),
  };
}

/** Quick chanda amounts in paise (₹100, ₹500, ₹1,000, ₹2,000). */
export const QUICK_AMOUNTS_PAISE = [10000, 50000, 100000, 200000];

/** Open items for this person, or null when the server cannot be reached. */
export async function fetchTodo(
  baseUrl: string,
  session: Session,
  can: Can,
  fetchImpl: typeof fetch = fetch,
): Promise<Todo | null> {
  const todo: Todo = { vouchersAwaiting: 0, transfersAwaiting: 0, corrections: 0 };
  let reached = false;
  if (can.approveVouchers) {
    const v = await listVouchers(baseUrl, session, fetchImpl);
    if (v.ok) {
      reached = true;
      todo.vouchersAwaiting = v.vouchers.filter((x) => x.status === 'awaiting_approval').length;
    }
    const t = await listTransfers(baseUrl, session, fetchImpl);
    if (t.ok) {
      reached = true;
      todo.transfersAwaiting = t.transfers.filter((x) => x.status === 'awaiting_approval').length;
    }
  }
  if (can.approveCorrections) {
    const c = await listCorrections(baseUrl, session, 'pending', fetchImpl);
    if (c.ok) {
      reached = true;
      todo.corrections = c.corrections.filter((x) => x.status === 'pending').length;
    }
  }
  return reached ? todo : null;
}

export type CardTab = 'home' | 'vouchers' | 'transfers' | 'funds';

export interface ActionCard {
  id: 'attention' | 'vouchers' | 'transfers' | 'corrections' | 'unsent';
  count: number;
  tone: 'bad' | 'wait';
  tab: CardTab;
}

/** Cards in the order of urgency: broken sends, approvals, corrections, then things waiting to send. */
export function buildActionCards(input: {
  todo: Todo | null;
  unsent: number;
  attention: number;
  can: Can;
}): ActionCard[] {
  const { todo, unsent, attention, can } = input;
  const cards: ActionCard[] = [];
  if (attention > 0) cards.push({ id: 'attention', count: attention, tone: 'bad', tab: 'home' });
  if (todo && can.approveVouchers && todo.vouchersAwaiting > 0)
    cards.push({ id: 'vouchers', count: todo.vouchersAwaiting, tone: 'wait', tab: 'vouchers' });
  if (todo && can.approveVouchers && todo.transfersAwaiting > 0)
    cards.push({ id: 'transfers', count: todo.transfersAwaiting, tone: 'wait', tab: 'transfers' });
  if (todo && can.approveCorrections && todo.corrections > 0)
    cards.push({ id: 'corrections', count: todo.corrections, tone: 'wait', tab: 'funds' });
  if (unsent > 0) cards.push({ id: 'unsent', count: unsent, tone: 'wait', tab: 'home' });
  return cards;
}
