import assert from 'node:assert/strict';
import test from 'node:test';
import { getPublicPageTitle } from '../src/config.ts';
import { formatReportRows } from '../src/lib/publicReport.ts';

test('public-web exports page title', () => {
  assert.equal(getPublicPageTitle(), 'Hamari Masjid — Public Monthly Summary');
});

test('E-REP / E-I18N: formatReportRows formats totals in Indian grouping for en and ur', () => {
  const report = {
    institutionId: '11111111-1111-4111-8111-111111111111',
    institutionName: 'Masjid Noor',
    yearMonth: '2026-12',
    revision: 1,
    publishedAt: '2026-12-11T00:00:00Z',
    funds: [
      {
        fundCode: 'general',
        openingPaise: 10000000,
        totalInPaise: 500000,
        totalOutPaise: 200000,
        closingPaise: 10300000,
      },
    ],
  };

  const enRows = formatReportRows(report, 'en');
  assert.equal(enRows[0].fundCode, 'General');
  assert.equal(enRows[0].openingFormatted, '₹1,00,000.00');
  assert.equal(enRows[0].closingFormatted, '₹1,03,000.00');

  const urRows = formatReportRows(report, 'ur');
  assert.equal(urRows[0].fundCode, 'عمومی فنڈ');
  assert.equal(urRows[0].openingFormatted, '₹1,00,000.00');
});
