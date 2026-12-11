import assert from 'node:assert/strict';
import test from 'node:test';
import { decryptWithPin, encryptWithPin } from '../src/offline/pinCrypto.ts';
import { parseRupeesToPaise } from '../src/offline/rupeesToPaise.ts';
import { OfflineQueue } from '../src/offline/syncQueue.ts';

test('P1-2b / P0-8: PIN encryption round-trips with correct PIN and fails with wrong PIN', async () => {
  const payload = [{ id: '1', kind: 'chanda_record', amountPaise: 50000 }];
  const envelope = await encryptWithPin('1234', payload);

  const decrypted = await decryptWithPin<typeof payload>('1234', envelope);
  assert.deepEqual(decrypted, payload);

  await assert.rejects(() => decryptWithPin('9999', envelope));
});

test('E-SYNC: OfflineQueue isolates accounts, preserves failed items, and blocks sign-out when unsent', async () => {
  const queue = new OfflineQueue();
  const MOSQUE_A = '11111111-1111-4111-8111-111111111111';

  const item1 = queue.enqueue({
    accountUid: 'user-1',
    institutionId: MOSQUE_A,
    kind: 'household_create',
    payload: { headName: 'Tariq' },
    createdAt: '2026-12-10T10:00:00Z',
  });
  const item2 = queue.enqueue({
    accountUid: 'user-1',
    institutionId: MOSQUE_A,
    kind: 'chanda_record',
    payload: { amountPaise: 50000 },
    createdAt: '2026-12-10T10:05:00Z',
  });
  queue.enqueue({
    accountUid: 'user-2',
    institutionId: MOSQUE_A,
    kind: 'chanda_record',
    payload: { amountPaise: 10000 },
  });

  // Account isolation
  assert.equal(queue.listForAccount('user-1', MOSQUE_A).length, 2);
  assert.equal(queue.listForAccount('user-2', MOSQUE_A).length, 1);
  assert.equal(queue.canSignOutWithoutWarning('user-1', MOSQUE_A), false);

  // Sync: item1 succeeds, item2 fails non-retryably -> stays visible as needs_attention
  await queue.syncPending('user-1', MOSQUE_A, async (item) => {
    if (item.id === item1.id) return { ok: true };
    if (item.id === item2.id) return { ok: false, retryable: false, reason: 'Fund not open' };
    return { ok: true };
  });

  const after = queue.listForAccount('user-1', MOSQUE_A);
  assert.equal(after[0].status, 'synced');
  assert.equal(after[1].status, 'needs_attention');
  assert.equal(after[1].reason, 'Fund not open');
  assert.equal(queue.canSignOutWithoutWarning('user-1', MOSQUE_A), false);
});

test('E-FIN: parseRupeesToPaise converts INR strings to integer paise', () => {
  assert.equal(parseRupeesToPaise('500'), 50000);
  assert.equal(parseRupeesToPaise('500.25'), 50025);
  assert.equal(parseRupeesToPaise('0'), null);
  assert.equal(parseRupeesToPaise('-10'), null);
  assert.equal(parseRupeesToPaise('12.345'), null);
  assert.equal(parseRupeesToPaise('abc'), null);
});
