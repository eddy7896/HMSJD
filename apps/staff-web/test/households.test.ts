import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  chandaHouseholdFields,
  fetchHouseholds,
  householdLabel,
  loadHouseholdCache,
  saveHouseholdCache,
} from '../src/offline/households.ts';

const session = { token: 't', institutionId: 'i1', uid: 'u', role: 'treasurer' } as never;

test('fetchHouseholds keeps active households, sorted by lane then name', async () => {
  const f = (async () =>
    new Response(
      JSON.stringify({
        households: [
          { id: '2', headName: 'B', lane: 'Z', houseOrLandmark: '1', active: true },
          { id: '1', headName: 'A', lane: 'Z', houseOrLandmark: '2', active: true },
          { id: '3', headName: 'C', lane: 'A', houseOrLandmark: '3', active: false },
        ],
      }),
      { status: 200 },
    )) as unknown as typeof fetch;
  const r = await fetchHouseholds('http://x', session, f);
  assert.ok(r.ok);
  assert.deepEqual(
    r.households.map((h) => h.id),
    ['1', '2'],
  );
});

test('chanda fields carry the household id and head name, or fall back without one', () => {
  const opts = [{ id: 'h1', headName: 'Abdul', lane: 'L1', houseOrLandmark: '4' }];
  assert.deepEqual(chandaHouseholdFields(opts, 'h1'), { householdId: 'h1', localReceiptHeadName: 'Abdul' });
  assert.deepEqual(chandaHouseholdFields(opts, ''), { localReceiptHeadName: 'Household' });
  assert.equal(householdLabel(opts[0]), 'Abdul (L1, 4)');
});

test('the household list is kept encrypted with the PIN and read back offline; a wrong PIN or another mosque gets nothing', async () => {
  const store = new Map<string, string>();
  const storage = {
    setItem: (k: string, v: string) => void store.set(k, v),
    getItem: (k: string) => store.get(k) ?? null,
  };
  const list = [{ id: 'h1', headName: 'Abdul Karim', lane: 'L1', houseOrLandmark: '4' }];
  await saveHouseholdCache(storage, '2468', 'i1', list);
  assert.ok(![...store.values()].some((v) => v.includes('Abdul')), 'names are not stored in plain text');
  assert.deepEqual(await loadHouseholdCache(storage, '2468', 'i1'), list);
  assert.deepEqual(await loadHouseholdCache(storage, '0000', 'i1'), []);
  assert.deepEqual(await loadHouseholdCache(storage, '2468', 'i2'), []);
  await saveHouseholdCache(storage, '', 'i1', []);
  assert.deepEqual(await loadHouseholdCache(storage, '2468', 'i1'), list, 'no PIN, nothing written');
});
