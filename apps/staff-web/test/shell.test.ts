import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const pub = (f: string) => new URL(`../public/${f}`, import.meta.url);

test('the manifest names icons that exist, including a maskable one', () => {
  const manifest = JSON.parse(readFileSync(pub('manifest.webmanifest'), 'utf8'));
  assert.ok(manifest.icons.some((i: { purpose?: string }) => i.purpose === 'maskable'));
  for (const icon of manifest.icons) assert.ok(existsSync(pub(icon.src.slice(1))), `${icon.src} exists`);
});

test('the service worker leaves the API and other addresses alone and keeps only GET pages and files', () => {
  const sw = readFileSync(pub('sw.js'), 'utf8');
  assert.match(sw, /url\.origin !== self\.location\.origin/);
  assert.match(sw, /startsWith\('\/api'\)/);
  assert.match(sw, /request\.method !== 'GET'/);
});

test('the service worker also keeps the fonts named inside the styles', () => {
  const sw = readFileSync(pub('sw.js'), 'utf8');
  assert.match(sw, /woff2/);
  assert.match(sw, /hmsjd-staff-shell-v2/);
});
