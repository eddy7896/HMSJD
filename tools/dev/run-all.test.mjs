import assert from 'node:assert/strict';
import test from 'node:test';
import { APP_TARGETS } from './run-all.mjs';

test('run-all defines api, staff-web, and public-web targets', () => {
  assert.deepEqual(
    APP_TARGETS.map((t) => t.name),
    ['api', 'staff-web', 'public-web'],
  );
});
