import assert from 'node:assert/strict';
import test from 'node:test';
import { filterHouseholds, type HouseholdOption } from '../src/offline/households.ts';
import { buildActionCards, fetchTodo, QUICK_AMOUNTS_PAISE } from '../src/offline/todo.ts';

const H: HouseholdOption[] = [
  { id: '1', headName: 'Abdul Rahman', lane: 'Lane 4', houseOrLandmark: 'House 12' },
  { id: '2', headName: 'Salma Begum', lane: 'Madina Road', houseOrLandmark: 'Blue gate' },
  { id: '3', headName: 'Yusuf Khan', lane: 'Lane 4', houseOrLandmark: 'House 7' },
];

test('household search: name, lane and house, any case, all words must match', () => {
  assert.equal(filterHouseholds(H, '').length, 3);
  assert.deepEqual(
    filterHouseholds(H, 'rahman').map((h) => h.id),
    ['1'],
  );
  assert.deepEqual(
    filterHouseholds(H, 'LANE 4').map((h) => h.id),
    ['1', '3'],
  );
  assert.deepEqual(
    filterHouseholds(H, 'lane 4 house 7').map((h) => h.id),
    ['3'],
  );
  assert.deepEqual(
    filterHouseholds(H, 'blue').map((h) => h.id),
    ['2'],
  );
  assert.equal(filterHouseholds(H, 'zzz').length, 0);
});

test('quick amounts are integer paise', () => {
  assert.deepEqual(QUICK_AMOUNTS_PAISE, [10000, 50000, 100000, 200000]);
});

const none = { vouchersAwaiting: 0, transfersAwaiting: 0, corrections: 0 };
const can = { approveVouchers: true, approveCorrections: true };

test('action cards: calm when nothing is open', () => {
  assert.deepEqual(buildActionCards({ todo: none, unsent: 0, attention: 0, can }), []);
});

test('action cards: order is attention, approvals, corrections, waiting to send', () => {
  const cards = buildActionCards({
    todo: { vouchersAwaiting: 2, transfersAwaiting: 1, corrections: 3 },
    unsent: 4,
    attention: 1,
    can,
  });
  assert.deepEqual(
    cards.map((c) => c.id),
    ['attention', 'vouchers', 'transfers', 'corrections', 'unsent'],
  );
  assert.equal(cards[1].count, 2);
  assert.equal(cards[1].tab, 'vouchers');
  assert.equal(cards[0].tone, 'bad');
});

test('action cards: approvals are hidden from people who cannot approve; unknown (offline) counts are skipped', () => {
  const cards = buildActionCards({
    todo: { vouchersAwaiting: 2, transfersAwaiting: 1, corrections: 3 },
    unsent: 0,
    attention: 0,
    can: { approveVouchers: false, approveCorrections: false },
  });
  assert.deepEqual(cards, []);
  assert.deepEqual(
    buildActionCards({ todo: null, unsent: 1, attention: 0, can }).map((c) => c.id),
    ['unsent'],
  );
});

test('fetchTodo counts open items and returns null when offline', async () => {
  const session = { uid: 'u', token: 't', institutionId: 'i', role: 'president' };
  const ok = (body: unknown) => async () => new Response(JSON.stringify(body), { status: 200 });
  const f = (async (url: string) => {
    if (url.includes('/vouchers')) return ok({ vouchers: [{ status: 'awaiting_approval' }, { status: 'approved' }] })();
    if (url.includes('/transfers')) return ok({ transfers: [{ status: 'awaiting_approval' }] })();
    return ok({ corrections: [{ status: 'pending' }, { status: 'pending' }] })();
  }) as unknown as typeof fetch;
  const r = await fetchTodo('http://x', session, { approveVouchers: true, approveCorrections: true }, f);
  assert.deepEqual(r, { vouchersAwaiting: 1, transfersAwaiting: 1, corrections: 2 });
  const off = (async () => {
    throw new Error('offline');
  }) as unknown as typeof fetch;
  assert.equal(await fetchTodo('http://x', session, can, off), null);
});
