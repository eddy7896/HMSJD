import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { getAppTitle } from '../src/config.ts';

test('staff-web exports app title and valid PWA manifest', () => {
  assert.equal(getAppTitle(), 'Hamari Masjid — Staff');
  const manifest = JSON.parse(readFileSync(resolve('public/manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');
});
