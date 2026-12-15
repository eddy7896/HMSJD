import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chandaHouseholdFields, fetchHouseholds, householdLabel } from '../src/offline/households.ts';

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
