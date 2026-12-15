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

test('findPinnedNode looks in the nvm folders for the pinned version, and says null when it is not installed', async () => {
  const { findPinnedNode } = await import('./run-all.mjs');
  const have = new Set(['/h/.nvm/versions/node/v26.13.1/bin/node']);
  const exists = (p) => have.has(p);
  assert.equal(findPinnedNode('26.13.1', { home: '/h', exists, nvmDir: undefined }), '/h/.nvm/versions/node/v26.13.1/bin/node');
  assert.equal(findPinnedNode('v26.13.1', { home: '/h', exists, nvmDir: '/other' }), '/h/.nvm/versions/node/v26.13.1/bin/node');
  assert.equal(findPinnedNode('26.99.0', { home: '/h', exists, nvmDir: undefined }), null);
});
