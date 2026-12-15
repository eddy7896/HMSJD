import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canPublishReport,
  isYearMonth,
  nextRevision,
  previewReport,
  publishReport,
  reportMessage,
} from '../src/offline/report.ts';
import type { Session } from '../src/offline/session.ts';

const session: Session = { uid: 'u1', token: 'tok', institutionId: 'inst-1', role: 'president' };

function fakeFetch(status: number, body: unknown) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

test('R-3: only the president sees the publish button', () => {
  assert.equal(canPublishReport('president'), true);
  for (const r of ['treasurer', 'committee', 'public', undefined]) assert.equal(canPublishReport(r), false, String(r));
});

test('R-1: a month is YYYY-MM with a real month number', () => {
  assert.equal(isYearMonth('2026-12'), true);
  assert.equal(isYearMonth('2026-13'), false);
  assert.equal(isYearMonth('2026-00'), false);
  assert.equal(isYearMonth('26-12'), false);
  assert.equal(isYearMonth(''), false);
});

test('R-4: a late entry leads to the next revision, never an edit of the old one', () => {
  assert.equal(nextRevision({ publishedRevisions: 0 }), 1);
  assert.equal(nextRevision({ publishedRevisions: 2 }), 3);
});

test('R-3: preview and publish call the right routes, and a bad month is never sent', async () => {
  const p = fakeFetch(200, { yearMonth: '2026-12', institutionName: 'Masjid Noor', publishedRevisions: 1, funds: [] });
  const r = await previewReport('https://api.test', session, '2026-12', p.impl);
  assert.ok(r.ok && r.preview.publishedRevisions === 1);
  assert.equal(p.calls[0].url, 'https://api.test/api/v1/reports/2026-12/preview');

  const q = fakeFetch(201, {
    report: { yearMonth: '2026-12', revision: 2, publishedAt: 'x', institutionName: 'Masjid Noor' },
  });
  const pub = await publishReport('https://api.test', session, '2026-12', q.impl);
  assert.ok(pub.ok && pub.report.revision === 2);
  assert.equal(q.calls[0].init.method, 'POST');
  assert.equal(q.calls[0].init.body, '{}', 'the server takes the name and the waiting vouchers itself');

  assert.deepEqual(await publishReport('https://api.test', session, '2026-13', q.impl), {
    ok: false,
    reason: 'VALIDATION_FAILED',
  });
  assert.equal(q.calls.length, 1);
});

test('R-3: the answers are worded for the president', async () => {
  const blocked = fakeFetch(409, { code: 'VOUCHERS_AWAITING_APPROVAL' });
  const r = await publishReport('https://api.test', session, '2026-12', blocked.impl);
  assert.deepEqual(r, { ok: false, reason: 'VOUCHERS_AWAITING_APPROVAL' });
  assert.match(reportMessage('VOUCHERS_AWAITING_APPROVAL'), /voucher/i);
  assert.match(reportMessage('CORRECTIONS_PENDING'), /correction/i);
  assert.match(reportMessage('FORBIDDEN'), /president/i);
  assert.match(reportMessage('HTTP_500'), /HTTP_500/);
});
