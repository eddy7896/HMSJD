import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import jsQR from 'jsqr';
import { LOGO_MARK_SVG } from '../src/offline/logoMark.ts';
import { buildQrModel, buildQrSvg, publicReportUrl, svgToDataUrl, underLogo } from '../src/offline/qr.ts';

const URL_A = 'https://hamari-masjid.example/reports/11111111-1111-4111-8111-111111111111/2026-12';

/** Draws the model the way the SVG does (white box and logo included) into pixels a scanner can read. */
function render(model: ReturnType<typeof buildQrModel>, scale = 8) {
  const quiet = 4;
  const size = (model.count + quiet * 2) * scale;
  const data = new Uint8ClampedArray(size * size * 4).fill(255);
  const paint = (x0: number, y0: number, x1: number, y1: number, v: number) => {
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * size + x) * 4;
        data[i] = data[i + 1] = data[i + 2] = v;
      }
    }
  };
  for (let r = 0; r < model.count; r++) {
    for (let c = 0; c < model.count; c++) {
      if (model.isDark(r, c) && !underLogo(model, r, c)) {
        paint((c + quiet) * scale, (r + quiet) * scale, (c + quiet + 1) * scale, (r + quiet + 1) * scale, 0);
      }
    }
  }
  // The logo is mostly dark green and white: paint its worst case, a solid dark square over the box.
  const a = (model.logoFrom + quiet) * scale;
  const b = (model.logoTo + quiet) * scale;
  paint(a + scale / 2, a + scale / 2, b - scale / 2, b - scale / 2, 60);
  return { data, size };
}

test('TOK-6: the logo copy is exactly the design system file', () => {
  const file = readFileSync(
    new URL('../../../documentation/design-system/logo/logo-mark.svg', import.meta.url),
    'utf8',
  );
  assert.equal(LOGO_MARK_SVG, file.trim());
});

test('P3-3: a QR code with the logo in the middle still scans back to the exact link', () => {
  for (const url of [URL_A, 'https://example.org/reports/x/2026-01']) {
    const { data, size } = render(buildQrModel(url));
    const found = jsQR(data, size, size);
    assert.ok(found, `scanner found no code for ${url}`);
    assert.equal(found.data, url);
  }
});

test('P3-3: the logo hides well under a tenth of the code, within what level H can repair', () => {
  const m = buildQrModel(URL_A);
  const hidden = (m.logoTo - m.logoFrom) ** 2 / m.count ** 2;
  assert.ok(hidden < 0.1, `logo covers ${(hidden * 100).toFixed(1)}%`);
  assert.ok(m.logoTo - m.logoFrom >= 5);
  // The three corner finder patterns stay clear of the logo.
  assert.equal(underLogo(m, 3, 3), false);
  assert.equal(underLogo(m, 3, m.count - 4), false);
  assert.equal(underLogo(m, m.count - 4, 3), false);
});

test('P3-3: the picture is plain SVG with the logo inside, and leaks nothing but modules', () => {
  const svg = buildQrSvg(URL_A);
  assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="0 0 \d+ \d+"/);
  assert.ok(svg.includes('fill="#0b6b50"') && svg.includes('<title>Hamari Masjid mark</title>'), 'logo is inside');
  assert.equal(svg.includes('hamari-masjid.example'), false, 'the link is only in the modules');
  assert.equal(svg.includes('<script'), false);
  assert.ok(svgToDataUrl(svg).startsWith('data:image/svg+xml;charset=utf-8,%3Csvg'));
});

test('P3-3: the public link points to the mosque and month, encoded', () => {
  assert.equal(publicReportUrl('https://pub.example/', 'abc', '2026-12'), 'https://pub.example/reports/abc/2026-12');
  assert.equal(publicReportUrl('https://pub.example', 'a/b', '2026-12'), 'https://pub.example/reports/a%2Fb/2026-12');
});
