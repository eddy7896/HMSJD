import assert from 'node:assert/strict';
import test from 'node:test';
import { getPublicPageTitle } from '../src/config.ts';

test('public-web exports page title', () => {
  assert.equal(getPublicPageTitle(), 'Hamari Masjid — Public Monthly Summary');
});
