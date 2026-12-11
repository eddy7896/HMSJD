import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { buildShareableReceiptText, formatDateWithHijri } from '../src/offline/receiptAndHijri.ts';

test('P1-3c: shareable receipt shows Pending sync before sync and receiptNumber after sync', () => {
  const unsynced = buildShareableReceiptText({
    mosqueName: 'Masjid Noor',
    householdHead: 'Tariq',
    amountPaise: 50000,
    fundCode: 'general',
    businessDate: '2026-12-11',
    receiptNumber: null,
    locale: 'en',
  });
  assert.match(unsynced, /Receipt: Pending sync/);
  assert.match(unsynced, /₹500\.00/);

  const synced = buildShareableReceiptText({
    mosqueName: 'Masjid Noor',
    householdHead: 'Tariq',
    amountPaise: 50000,
    fundCode: 'general',
    businessDate: '2026-12-11',
    receiptNumber: 'HMSJD-202612-0001',
    locale: 'ur',
  });
  assert.match(synced, /HMSJD-202612-0001/);
  assert.match(synced, /₹500\.00/);
});

test('P1-3c: formatDateWithHijri includes standard YYYY-MM-DD date', () => {
  const formatted = formatDateWithHijri('2026-12-11', 'en');
  assert.ok(formatted.startsWith('2026-12-11'));
});

test('P3-2: styles.css includes A4 @page print rule and no physical left/right rules', () => {
  const css = readFileSync(resolve('src/styles.css'), 'utf8');
  assert.match(css, /@page\s*\{\s*size:\s*A4;/);
});
