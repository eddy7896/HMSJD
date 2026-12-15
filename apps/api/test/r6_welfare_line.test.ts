import assert from 'node:assert/strict';
import test from 'node:test';
import { toPaise } from '../src/domain/money.ts';
import { toPublicReportOutput } from '../src/services/reportService.ts';

const row = (fundCode: string, n: number) => ({
  fundCode,
  openingPaise: toPaise(n * 100),
  totalInPaise: toPaise(n * 10),
  totalOutPaise: toPaise(n),
  closingPaise: toPaise(n * 100 + n * 10 - n),
});

test('R-6: the public output has one combined welfare line, not Zakat, Sadaqat, Fitr and Imdad apart', () => {
  const out = toPublicReportOutput({
    id: 's1',
    institutionId: 'i1',
    institutionName: 'Masjid',
    yearMonth: '2026-12',
    revision: 1,
    publishedAt: '2026-12-15T00:00:00Z',
    publishedByUserId: 'u',
    funds: [
      row('general', 1),
      row('property_income', 2),
      row('capital', 3),
      row('zakat', 4),
      row('sadaqat', 5),
      row('fitr', 6),
      row('imdad', 7),
    ],
  } as never);
  const codes = out.funds.map((f) => f.fundCode);
  assert.deepEqual(codes, ['general', 'property_income', 'capital', 'welfare']);
  const w = out.funds.find((f) => f.fundCode === 'welfare');
  assert.equal(w?.openingPaise, toPaise((4 + 5 + 6 + 7) * 100));
  assert.equal(w?.totalInPaise, toPaise((4 + 5 + 6 + 7) * 10));
  assert.equal(w?.totalOutPaise, toPaise(4 + 5 + 6 + 7));
  assert.equal(w?.closingPaise, toPaise((4 + 5 + 6 + 7) * 109));
});
