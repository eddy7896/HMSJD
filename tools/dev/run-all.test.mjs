import assert from 'node:assert/strict';
import test from 'node:test';
import { APP_TARGETS } from './run-all.mjs';

test('run-all defines api, staff-web, and public-web targets', () => {
  assert.deepEqual(
    APP_TARGETS.map((t) => t.name),
    ['api', 'staff-web', 'public-web'],
  );
});

test('demo mode swaps only the API for the seeded in-memory server and needs no database', async () => {
  const { DEMO_API_COMMAND } = await import('./run-all.mjs');
  assert.deepEqual(DEMO_API_COMMAND, ['node', ['tools/dev/demo-api.mjs']]);
});
