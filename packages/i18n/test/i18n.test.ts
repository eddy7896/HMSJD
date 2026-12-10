import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { formatInrPaise, getDirection, t } from '../src/index.ts';

test('E-I18N: en and ur locales have identical translation keys and ur is marked unreviewed', () => {
  const en = JSON.parse(readFileSync(resolve('src/locales/en.json'), 'utf8'));
  const ur = JSON.parse(readFileSync(resolve('src/locales/ur.json'), 'utf8'));

  assert.deepEqual(Object.keys(en.strings).sort(), Object.keys(ur.strings).sort());
  assert.equal(ur._meta.reviewed, false);
  assert.equal(t('en', 'sync.waiting'), 'Waiting');
  assert.equal(t('ur', 'sync.waiting'), 'انتظار میں');
});

test('E-RTL: getDirection returns ltr for en and rtl for ur', () => {
  assert.equal(getDirection('en'), 'ltr');
  assert.equal(getDirection('ur'), 'rtl');
});

test('E-I18N: formatInrPaise uses Indian digit grouping and Western digits', () => {
  assert.equal(formatInrPaise(0), '₹0.00');
  assert.equal(formatInrPaise(10000000), '₹1,00,000.00');
  assert.equal(formatInrPaise(-5050), '-₹50.50');
});
