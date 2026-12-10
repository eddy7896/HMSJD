import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.ts';
import { InMemoryHouseholdStore } from '../src/repositories/householdRepository.ts';

const MOSQUE_A = '11111111-1111-4111-8111-111111111111';
const MOSQUE_B = '22222222-2222-4222-8222-222222222222';

test('E-HH / E-RBAC / E-AUD / E-TEN: household CRUD, role walls, version conflict, and deactivation', async () => {
  const householdStore = new InMemoryHouseholdStore();
  const app = await buildApp({
    nodeEnv: 'test',
    allowTestTokens: true,
    householdStore,
    lookupMembership: async (uid, institutionId) => {
      if (institutionId === MOSQUE_A && uid === 'treas-a') {
        return {
          institutionId: MOSQUE_A,
          appUserId: 'u-treas-a',
          role: 'treasurer',
          canApproveVouchers: false,
          active: true,
        };
      }
      if (institutionId === MOSQUE_A && uid === 'pres-a') {
        return {
          institutionId: MOSQUE_A,
          appUserId: 'u-pres-a',
          role: 'president',
          canApproveVouchers: true,
          active: true,
        };
      }
      if (institutionId === MOSQUE_A && uid === 'comm-a') {
        return {
          institutionId: MOSQUE_A,
          appUserId: 'u-comm-a',
          role: 'committee',
          canApproveVouchers: false,
          active: true,
        };
      }
      if (institutionId === MOSQUE_B && uid === 'treas-b') {
        return {
          institutionId: MOSQUE_B,
          appUserId: 'u-treas-b',
          role: 'treasurer',
          canApproveVouchers: false,
          active: true,
        };
      }
      return null;
    },
  });

  try {
    // 1. Non-integer pledge rejected
    const nonInteger = 1 / 2;
    const badMoney = await app.inject({
      method: 'POST',
      url: '/api/v1/households',
      headers: { authorization: 'Bearer test:treas-a', 'x-institution-id': MOSQUE_A },
      payload: { headName: 'Tariq', lane: 'Lane 1', houseOrLandmark: 'House 12', pledgePaise: nonInteger },
    });
    assert.equal(badMoney.statusCode, 400);
    assert.equal(badMoney.json().code, 'INVALID_MONEY');

    // 2. Treasurer creates household
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/households',
      headers: { authorization: 'Bearer test:treas-a', 'x-institution-id': MOSQUE_A },
      payload: { headName: 'Tariq', lane: 'Lane 1', houseOrLandmark: 'House 12', pledgePaise: 50000 },
    });
    assert.equal(createRes.statusCode, 201);
    const created = createRes.json().household;
    assert.equal(created.version, 1);
    assert.equal(created.active, true);

    // 3. President can read, cannot create/update/deactivate
    const presList = await app.inject({
      method: 'GET',
      url: '/api/v1/households?lane=Lane%201',
      headers: { authorization: 'Bearer test:pres-a', 'x-institution-id': MOSQUE_A },
    });
    assert.equal(presList.statusCode, 200);
    assert.equal(presList.json().households.length, 1);

    const presCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/households',
      headers: { authorization: 'Bearer test:pres-a', 'x-institution-id': MOSQUE_A },
      payload: { headName: 'Blocked', lane: 'Lane 1', houseOrLandmark: 'House 13' },
    });
    assert.equal(presCreate.statusCode, 403);

    // 4. Committee cannot read households
    const commList = await app.inject({
      method: 'GET',
      url: '/api/v1/households',
      headers: { authorization: 'Bearer test:comm-a', 'x-institution-id': MOSQUE_A },
    });
    assert.equal(commList.statusCode, 403);

    // 5. Treasurer updates household (v1 -> v2) and stale v1 conflicts
    const updateRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/households/${created.id}`,
      headers: { authorization: 'Bearer test:treas-a', 'x-institution-id': MOSQUE_A },
      payload: { expectedVersion: 1, lane: 'Lane 2' },
    });
    assert.equal(updateRes.statusCode, 200);
    assert.equal(updateRes.json().household.version, 2);
    assert.equal(updateRes.json().household.lane, 'Lane 2');

    const conflictRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/households/${created.id}`,
      headers: { authorization: 'Bearer test:treas-a', 'x-institution-id': MOSQUE_A },
      payload: { expectedVersion: 1, lane: 'Lane 3' },
    });
    assert.equal(conflictRes.statusCode, 409);

    // 6. Mosque B treasurer cannot see or deactivate Mosque A household
    const bList = await app.inject({
      method: 'GET',
      url: '/api/v1/households',
      headers: { authorization: 'Bearer test:treas-b', 'x-institution-id': MOSQUE_B },
    });
    assert.equal(bList.statusCode, 200);
    assert.equal(bList.json().households.length, 0);

    const bDeactivate = await app.inject({
      method: 'POST',
      url: `/api/v1/households/${created.id}/deactivate`,
      headers: { authorization: 'Bearer test:treas-b', 'x-institution-id': MOSQUE_B },
      payload: { expectedVersion: 2 },
    });
    assert.equal(bDeactivate.statusCode, 404);

    // 7. Treasurer deactivates household and audit events are recorded
    const deactivateRes = await app.inject({
      method: 'POST',
      url: `/api/v1/households/${created.id}/deactivate`,
      headers: { authorization: 'Bearer test:treas-a', 'x-institution-id': MOSQUE_A },
      payload: { expectedVersion: 2 },
    });
    assert.equal(deactivateRes.statusCode, 200);
    assert.equal(deactivateRes.json().household.active, false);
    assert.equal(deactivateRes.json().household.version, 3);
    assert.equal(householdStore.audits.length, 3);
  } finally {
    await app.close();
  }
});
