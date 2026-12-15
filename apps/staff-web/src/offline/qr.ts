/**
 * A QR code that links to a published month, with the mosque's logo in the middle. The code uses the highest
 * error correction (level H, about 30% of the code may be unreadable) and the logo covers well under a tenth
 * of it, so phones still scan it. Drawn as plain SVG; no network and no tracking.
 */
import qrcode from 'qrcode-generator';
import { LOGO_MARK_SVG } from './logoMark.ts';

const QUIET_ZONE = 4; // modules of white around the code, as the QR standard asks
const LOGO_SHARE = 0.26; // white box side as a share of the code side: about 7% of the area

export interface QrModel {
  /** Modules per side, without the quiet zone. */
  count: number;
  isDark: (row: number, col: number) => boolean;
  /** Modules (inside the quiet zone) the logo box covers: [from, to) on both axes. */
  logoFrom: number;
  logoTo: number;
}

export function buildQrModel(text: string): QrModel {
  const qr = qrcode(0, 'H');
  qr.addData(text);
  qr.make();
  const count = qr.getModuleCount();
  const box = Math.max(5, Math.round(count * LOGO_SHARE)) | 1; // odd, so it centres on a module
  const logoFrom = Math.floor((count - box) / 2);
  return { count, isDark: (r, c) => qr.isDark(r, c), logoFrom, logoTo: logoFrom + box };
}

/** Is a module hidden under the logo box? */
export function underLogo(model: QrModel, row: number, col: number): boolean {
  return row >= model.logoFrom && row < model.logoTo && col >= model.logoFrom && col < model.logoTo;
}

/** The logo's drawing without its outer svg tag, so it can sit inside the QR picture. */
function logoInner(): string {
  const m = LOGO_MARK_SVG.match(/^<svg[^>]*>([\s\S]*)<\/svg>$/);
  if (!m) throw new Error('logo mark is not an svg');
  return m[1];
}

/** The QR code as an SVG picture: dark modules, a white box in the middle, then the logo on the box. */
export function buildQrSvg(text: string): string {
  const model = buildQrModel(text);
  const size = model.count + QUIET_ZONE * 2;
  let d = '';
  for (let r = 0; r < model.count; r++) {
    for (let c = 0; c < model.count; c++) {
      if (model.isDark(r, c) && !underLogo(model, r, c)) d += `M${c + QUIET_ZONE} ${r + QUIET_ZONE}h1v1h-1z`;
    }
  }
  const box = model.logoTo - model.logoFrom;
  const at = model.logoFrom + QUIET_ZONE;
  const pad = 0.6; // a white border around the logo, in modules
  const logoSide = box - pad * 2;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="256" height="256" role="img" ` +
    `aria-label="QR code for the published report">` +
    `<rect width="${size}" height="${size}" fill="#ffffff"/>` +
    `<path d="${d}" fill="#000000"/>` +
    `<rect x="${at}" y="${at}" width="${box}" height="${box}" fill="#ffffff"/>` +
    `<svg x="${at + pad}" y="${at + pad}" width="${logoSide}" height="${logoSide}" viewBox="0 0 64 64">${logoInner()}</svg>` +
    `</svg>`
  );
}

export function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Where the public page for a published month lives. */
export function publicReportUrl(publicBase: string, institutionId: string, yearMonth: string): string {
  return `${publicBase.replace(/\/+$/, '')}/reports/${encodeURIComponent(institutionId)}/${encodeURIComponent(yearMonth)}`;
}
