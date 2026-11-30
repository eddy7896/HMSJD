#!/usr/bin/env node
// Design check: proves the design tokens meet the design rules in 15-design-system.md, builds the generated
// token files from the one source (tokens.json), and scans product code for design-rule breaches. Zero dependencies.
// Usage: node tools/checks/design-check.mjs [check|build|scan] [--dir documentation/design-system] [--root .] [--json]
//   check (default)  every rule the tokens break; also fails if tokens.css or tokens.js is stale
//   build            write tokens.css and tokens.js from tokens.json
//   scan             likely breaches in CSS and UI code under --root (pattern matching, not analysis)
// Silence one code line with a comment on it or the line above: `unslop-allow MOT-2: reason`. The reason is required.
// Exit codes: 0 clean, 1 findings, 2 missing or unreadable tokens.json.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const RGBA = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*(0|1|0?\.\d+)\s*)?\)$/i;
const GENERIC = /\b(serif|sans-serif|monospace|system-ui|ui-sans-serif|ui-serif|ui-monospace|cursive)\b/;
const REQUIRED_PAIRS = [['text', 'bg'], ['text-secondary', 'bg'], ['text', 'surface'], ['on-primary', 'primary']];
const TEXT_TIERS = new Set(['text', 'text-secondary', 'text-tertiary']);
// SRF-3: one accent (primary); everything else is neutral or carries meaning.
const NAMED = /^(bg|surface(-raised|-sunken)?|border(-strong)?|text(-secondary|-tertiary)?|primary(-hover|-pressed|-soft)?|on-[a-z-]+|success|warning|danger|info|focus|scrim|chart-\d+)$/;
const RADII = { sm: [6, 8], md: [12, 16], lg: [20, 24], full: [9999, 9999] };
const ROLES = new Set(['heading', 'body', 'label']);
export const DEFAULT_LIMITS = { minBody: 16, minText: 12, minLabel: 11, targetMin: 44, focusMin: 2, feedbackMax: 100, motionMin: 150, motionMax: 250 };

function rgb(value) {
  if (HEX.test(value)) {
    let h = value.slice(1);
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 1 };
  }
  const m = String(value).match(RGBA);
  return m ? { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] } : null;
}
const isColour = (v) => !!rgb(v) && (HEX.test(v) || [1, 2, 3].every((i) => +String(v).match(RGBA)[i] <= 255));
function luminanceOf({ r, g, b }) {
  const [x, y, z] = [r, g, b].map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * x + 0.7152 * y + 0.0722 * z;
}
export const luminance = (value) => luminanceOf(rgb(value));
// A translucent foreground is composited over the (opaque) background before the ratio is taken.
export function contrast(fg, bg) {
  const b = rgb(bg); const f = rgb(fg);
  const mix = { r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a) };
  const [x, y] = [luminanceOf(mix), luminanceOf(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const kebab = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/[^A-Za-z0-9]+/g, '-').toLowerCase();
const layers = (shadow) => String(shadow).split(/,(?![^(]*\))/).map((s) => s.trim()).filter(Boolean);
const between = (v, [lo, hi]) => typeof v === 'number' && v >= lo && v <= hi;

// Every rule the tokens break, as { rule, path, message }.
export function check(tokens) {
  const out = [];
  const add = (rule, path, message) => out.push({ rule, path, message });
  const L = { ...DEFAULT_LIMITS, ...(tokens.limits || {}) };
  for (const group of ['meta', 'color', 'font', 'type', 'space', 'radius', 'size', 'grid', 'shadow', 'motion']) if (!tokens[group]) add('TOK-3', group, `the "${group}" group is missing`);

  // Colour (TOK-3, SRF-1, SRF-3, SRF-6, TYP-5)
  const color = tokens.color || {};
  const themes = Object.keys(color).filter((k) => k !== 'contrast');
  if (!color.light) add('TOK-3', 'color.light', 'a light theme is required');
  for (const t of themes) for (const [name, value] of Object.entries(color[t])) {
    if (!isColour(value)) add('TOK-3', `color.${t}.${name}`, `"${value}" is not a hex or rgba() colour`);
    if (name.startsWith('text') && !TEXT_TIERS.has(name)) add('TYP-5', `color.${t}.${name}`, 'text colours are only text, text-secondary and text-tertiary; no extra greys');
    else if (!NAMED.test(name)) add('SRF-3', `color.${t}.${name}`, 'one accent only: emphasis uses primary, and other colours must carry a meaning (success, warning, danger, info) or be neutral');
  }
  const names = (t) => Object.keys(color[t] || {}).sort().join(',');
  for (const t of themes) if (t !== 'light' && names(t) !== names('light')) add('TOK-3', `color.${t}`, `theme "${t}" must define exactly the same colour names as "light"`);
  if (color.dark?.bg && isColour(color.dark.bg)) {
    const l = luminance(color.dark.bg);
    if (l < luminance('#0a0a0a') - 1e-6 || l > luminance('#161616') + 1e-6) add('SRF-6', 'color.dark.bg', 'use a charcoal canvas as light as #0A0A0A to #161616, never pure black');
  }
  const pairs = color.contrast || [];
  for (const [fg, bg] of REQUIRED_PAIRS) if (color.light?.[fg] && color.light?.[bg] && !pairs.some((p) => p[0] === fg && p[1] === bg)) add('SRF-1', 'color.contrast', `the pair ${fg} on ${bg} must be listed`);
  for (const [fg, bg, min = 4.5] of pairs) {
    if (min < 3) add('SRF-1', 'color.contrast', `${fg} on ${bg}: a minimum below 3 is not allowed`);
    if (fg === 'text-secondary' && min < 4.5) add('TYP-5', 'color.contrast', 'secondary text is real text and needs 4.5:1');
    for (const t of themes) {
      const a = color[t]?.[fg]; const b = color[t]?.[bg];
      if (!a || !b) { add('SRF-1', `color.${t}`, `${fg} on ${bg}: colour not defined`); continue; }
      if (!isColour(a) || !isColour(b)) continue;
      if (rgb(b).a < 1) { add('SRF-1', `color.${t}`, `${fg} on ${bg}: the background must be opaque`); continue; }
      const r = contrast(a, b);
      if (r < min) add('SRF-1', `color.${t}`, `${fg} on ${bg} is ${r.toFixed(2)}:1, below ${min}:1`);
    }
  }
  for (const t of ['text', 'text-secondary', 'text-tertiary']) if (color.light && !color.light[t]) add('TYP-5', `color.light.${t}`, 'the three text tiers are required');

  // Fonts and type (TOK-4, TYP-1, TYP-2, TYP-3)
  for (const [name, family] of Object.entries(tokens.font?.family || {})) if (!GENERIC.test(family)) add('TOK-4', `font.family.${name}`, 'needs a generic fallback such as sans-serif at the end');
  if (tokens.font && !tokens.font.license) add('TOK-4', 'font.license', 'record each font\'s licence, or "unverified"');
  const families = Object.entries(tokens.font?.family || {});
  const uiFamilies = families.filter(([, f]) => !/\b(monospace|ui-monospace)\b/.test(f));
  if (uiFamilies.length > 1 || families.length > 2) add('TYP-6', 'font.family', `${families.length} families (${families.map(([k]) => k).join(', ')}); use one UI family plus an optional monospace`);
  for (const [name, s] of Object.entries(tokens.type || {})) {
    const p = `type.${name}`;
    if (!(s.size > 0)) { add('TYP-1', p, 'size is missing'); continue; }
    if (!ROLES.has(s.role)) { add('TYP-3', p, 'role must be heading, body or label'); continue; }
    if (s.family && !tokens.font?.family?.[s.family]) add('TOK-4', p, `family "${s.family}" is not in font.family`);
    const floor = s.role === 'label' ? L.minLabel : L.minText;
    if (s.size < floor) add('TYP-1', p, `${s.size}px is below the ${floor}px floor`);
    if (s.role === 'body' && (s.weight ?? 400) < 400) add('TYP-7', p, `body weight ${s.weight} is too thin; use 400 or more`);
    const ratio = s.line / s.size;
    if (s.role === 'heading' && !between(ratio, [1.1, 1.2])) add('TYP-3', p, `heading line height is ${ratio.toFixed(2)} times the size; use 1.1 to 1.2`);
    if (s.role === 'body' && !between(ratio, [1.45, 1.6])) add('TYP-3', p, `body line height is ${ratio.toFixed(2)} times the size; use 1.45 to 1.6`);
    if (s.role === 'heading' && s.size >= 32 && !between(s.tracking, [-0.03, -0.02])) add('TYP-2', p, 'display headings (32px and up) track -0.02em to -0.03em');
    if (s.role === 'label' && s.uppercase) {
      if (!between(s.size, [11, 12])) add('TYP-2', p, 'uppercase labels are 11 to 12px');
      if (!between(s.tracking, [0.02, 0.04])) add('TYP-2', p, 'uppercase labels track +0.02em to +0.04em');
    }
  }
  if (tokens.type && !tokens.type.body) add('TYP-1', 'type.body', 'a body style is required');
  else if (tokens.type?.body?.size < L.minBody) add('TYP-1', 'type.body', `body text ${tokens.type.body.size}px is below ${L.minBody}px`);

  // Radius (RAD-2)
  if (tokens.radius) {
    const keys = Object.keys(tokens.radius).sort().join(',');
    if (keys !== 'full,lg,md,sm') add('RAD-2', 'radius', 'exactly four radius tokens: sm, md, lg and full');
    for (const [k, range] of Object.entries(RADII)) if (k in tokens.radius && !between(tokens.radius[k], range)) add('RAD-2', `radius.${k}`, `${tokens.radius[k]}px is outside ${range[0] === range[1] ? range[0] : `${range[0]} to ${range[1]}`}px`);
  }

  // Spacing, targets and widths (SPC-1 to SPC-4)
  for (const [name, v] of Object.entries(tokens.space || {})) if (v % 8 !== 0) add('SPC-1', `space.${name}`, `${v}px is off the 8px grid; put 4px steps in space-micro`);
  for (const [name, v] of Object.entries(tokens['space-micro'] || {})) if (v % 4 !== 0 || v > 20) add('SPC-1', `space-micro.${name}`, `micro spacing is 4, 12 or 20px, found ${v}px`);
  const z = tokens.size || {};
  if (tokens.size) {
    if (!(z['target-min'] >= L.targetMin)) add('SPC-3', 'size.target-min', `touch targets must be at least ${L.targetMin}px`);
    if (!between(z['control-height'], [32, 36])) add('SPC-3', 'size.control-height', 'desktop buttons and inputs are 32 to 36px tall');
    if (!(z['focus-ring'] >= L.focusMin)) add('A11Y-2', 'size.focus-ring', `the focus ring must be at least ${L.focusMin}px`);
    if (!between(z['card-padding'], [16, 20])) add('SPC-2', 'size.card-padding', 'card padding is 16 to 20px');
    if (!between(z['section-gap'], [32, 64])) add('SPC-2', 'size.section-gap', 'the gap between sections is 32 to 64px');
    else if (z['card-padding'] > z['section-gap']) add('SPC-2', 'size.card-padding', 'card padding must not exceed the gap between sections');
    if (!between(z['content-max'], [1200, 1280])) add('SPC-4', 'size.content-max', 'app containers are capped at 1200 to 1280px');
    if (!between(z['prose-ch'], [60, 75])) add('SPC-4', 'size.prose-ch', 'prose is capped at 60 to 75 characters');
  }

  // Grids (GRD-2)
  const g = tokens.grid;
  if (g) {
    if (g.desktop?.columns !== 12 || !between(g.desktop?.gutter, [20, 24])) add('GRD-2', 'grid.desktop', 'desktop uses 12 columns with 20 to 24px gutters');
    if (g.mobile?.columns !== 4 || g.mobile?.gutter !== 16 || g.mobile?.margin !== 16) add('GRD-2', 'grid.mobile', 'mobile uses 4 columns with 16px margins and gutters');
  }

  // Elevation and blur (SRF-4, SRF-5)
  const sh = tokens.shadow || {};
  if (tokens.shadow) {
    if (!sh.light || !sh.dark) add('SRF-4', 'shadow', 'shadows are defined per theme: light and dark');
    for (const [k, v] of Object.entries(sh.light || {})) if (layers(v).length < 2) add('SRF-4', `shadow.light.${k}`, 'light shadows have two layers: a tight ambient one and a soft directional one');
    for (const [k, v] of Object.entries(sh.dark || {})) if (!/inset\s+0\s+1px\s+0\s+rgba\(\s*255\s*,\s*255\s*,\s*255/.test(v)) add('SRF-4', `shadow.dark.${k}`, 'dark elevation uses a 1px translucent top highlight (inset 0 1px 0 rgba(255, 255, 255, 0.1)), not a drop shadow');
    if (sh.light && sh.dark && Object.keys(sh.light).sort().join() !== Object.keys(sh.dark).sort().join()) add('TOK-3', 'shadow', 'light and dark define the same shadow names');
  }
  if (tokens.blur) for (const [k, v] of Object.entries(tokens.blur)) if (k !== 'chrome') add('SRF-5', `blur.${k}`, 'blur is for floating chrome only; one token, "chrome"');
  else if (!between(v, [8, 24])) add('SRF-5', 'blur.chrome', `${v}px is outside 8 to 24px`);

  // Layers (LAY-1)
  const lay = Object.values(tokens.layer || {});
  if (lay.some((v, i) => i > 0 && v <= lay[i - 1])) add('LAY-1', 'layer', 'layers rise in order: dropdown, sticky, overlay, modal, toast');

  // Motion (MOT-1, MOT-2)
  const d = tokens.motion?.duration || {};
  for (const [k, v] of Object.entries(d)) {
    if (k === 'instant') { if (v > L.feedbackMax) add('MOT-1', 'motion.duration.instant', `press feedback must be under ${L.feedbackMax}ms`); }
    else if (k === 'micro') { if (!between(v, [100, L.motionMin])) add('MOT-1', 'motion.duration.micro', `${v}ms is outside 100 to ${L.motionMin}ms`); }
    else if (k === 'drawer') { if (!between(v, [L.motionMin, 349])) add('MOT-1', 'motion.duration.drawer', 'drawers must run under 350ms'); }
    else if (!between(v, [L.motionMin, L.motionMax])) add('MOT-1', `motion.duration.${k}`, `${v}ms is outside ${L.motionMin} to ${L.motionMax}ms`);
  }
  if (tokens.motion && !('instant' in d)) add('MOT-1', 'motion.duration.instant', 'an instant feedback duration is required');
  const e = tokens.motion?.easing || {};
  for (const [k, v] of Object.entries(e)) if (/\blinear\b/.test(v)) add('MOT-2', `motion.easing.${k}`, 'no linear easing for UI movement');
  if (tokens.motion && (!e.enter || !e.exit)) add('MOT-2', 'motion.easing', 'enter (ease-out) and exit (ease-in) easings are required');
  return out;
}

// The generated files. Never edit them by hand (TOK-2).
export function css(tokens) {
  const color = tokens.color || {};
  const num = (unit) => (v) => (typeof v === 'number' ? `${v}${unit}` : v);
  const vars = (obj, prefix, fmt = (v) => v) => Object.entries(obj || {}).map(([k, v]) => `  --${prefix}-${kebab(k)}: ${fmt(v)};`);
  const colours = (t) => Object.entries(color[t] || {}).map(([k, v]) => `  --color-${kebab(k)}: ${v};`);
  const shadows = (t) => vars(tokens.shadow?.[t], 'shadow');
  const type = Object.entries(tokens.type || {}).flatMap(([k, s]) => [
    `  --type-${kebab(k)}-size: ${s.size}px;`,
    ...(s.line ? [`  --type-${kebab(k)}-line: ${s.line}px;`] : []),
    ...(s.weight ? [`  --type-${kebab(k)}-weight: ${s.weight};`] : []),
    ...(s.family ? [`  --type-${kebab(k)}-family: var(--font-${kebab(s.family)});`] : []),
    `  --type-${kebab(k)}-tracking: ${s.tracking != null ? `${s.tracking}em` : 'normal'};`,
  ]);
  const size = Object.entries(tokens.size || {}).map(([k, v]) => (k === 'prose-ch' ? `  --size-prose: ${v}ch;` : `  --size-${kebab(k)}: ${num('px')(v)};`));
  const grid = Object.entries(tokens.grid || {}).flatMap(([bp, o]) => Object.entries(o).map(([k, v]) => `  --grid-${kebab(bp)}-${kebab(k)}: ${k === 'columns' ? v : `${v}px`};`));
  const inner = tokens.radius && tokens.size?.['card-padding'] != null ? ['  --radius-inner-card: max(0px, calc(var(--radius-md) - var(--size-card-padding)));', '  --radius-inner-modal: max(0px, calc(var(--radius-lg) - var(--size-card-padding)));'] : [];
  const root = [
    ...colours('light'),
    ...shadows('light'),
    ...vars(tokens.font?.family, 'font'),
    ...vars(tokens.font?.weight, 'weight'),
    ...type,
    ...vars(tokens.space, 'space', num('px')),
    ...vars(tokens['space-micro'], 'space-micro', num('px')),
    ...vars(tokens.radius, 'radius', num('px')),
    ...inner,
    ...size,
    ...grid,
    ...vars(tokens.blur, 'blur', num('px')),
    ...vars(tokens.layer, 'layer'),
    ...vars(tokens.motion?.duration, 'motion', num('ms')),
    ...vars(tokens.motion?.easing, 'ease'),
    '  --motion-move: 1;',
  ];
  let text = `/* Generated from tokens.json by design-check.mjs build. Do not edit (TOK-2). */\n:root {\n  color-scheme: light${color.dark ? ' dark' : ''};\n${root.join('\n')}\n}\n`;
  if (color.dark) {
    const dark = [...colours('dark'), ...shadows('dark')].join('\n');
    text += `@media (prefers-color-scheme: dark) {\n  :root:not([data-theme="light"]) {\n${dark.replace(/^/gm, '  ')}\n  }\n}\n:root[data-theme="dark"] {\n${dark}\n}\n`;
  }
  text += '/* Reduced motion: movement stops; fades keep their timing (MOT-4). Multiply distances by --motion-move. */\n@media (prefers-reduced-motion: reduce) {\n  :root {\n    --motion-move: 0;\n  }\n}\n';
  return text;
}
export const js = (tokens) => `// Generated from tokens.json by design-check.mjs build. Do not edit (TOK-2).\nwindow.UNSLOP_TOKENS = ${JSON.stringify(tokens, null, 2)};\n`;

// ---------- code scan ----------
// hub/ and documentation/ hold the kit's own pages, not product UI.
const SKIP_DIRS = new Set(['hub', 'documentation', 'node_modules', '.git', 'dist', 'build', 'out', 'coverage', '.next', '.nuxt', '.svelte-kit', '.turbo', '.cache', '.claude', 'vendor', '.venv', 'venv', 'target']);
const STYLE = /\.(css|scss|sass|less|pcss)$/;
const MARKUP = /\.(jsx|tsx|vue|svelte|html|astro)$/;
const isTest = (p) => /(^|\/)(tests?|__tests__|e2e|spec|fixtures?)\//.test(p) || /\.(test|spec|stories)\.[^/]+$/.test(p);
const ms = (text) => [...String(text).matchAll(/(\d*\.?\d+)(ms|s)\b/g)].map((m) => parseFloat(m[1]) * (m[2] === 's' ? 1000 : 1));
// SRF-3: shadows may be black, white or grey; anything with a hue is a glow.
const neutral = (c) => { const v = rgb(c); return !v || (Math.abs(v.r - v.g) < 8 && Math.abs(v.g - v.b) < 8); };
// CNT-1: marketing filler that says nothing about the product.
const BUZZ = /\b(elevat(e|es|ed|ing)|supercharg(e|es|ed|ing)|seamless(ly)?|unleash(es|ed|ing)?|next[- ]gen(eration)?|revolutioni[sz](e|es|ed|ing)|game[- ]chang(er|ing)|cutting[- ]edge|effortless(ly)?|empower(s|ed|ing)?|harness the power|world[- ]class|blazing(ly)?[- ]fast|unlock the power|take .{1,20} to the next level)\b/i;
const px = (text) => [...String(text).matchAll(/(-?\d*\.?\d+)px\b/g)].map((m) => Math.abs(parseFloat(m[1])));

export function scanRules(radii) {
  const allowed = new Set([0, ...Object.values(radii || { sm: 8, md: 16, lg: 24, full: 9999 })]);
  return [
    { id: 'SPC-1', files: [STYLE, MARKUP], message: 'spacing off the grid; use space tokens (8px steps) or space-micro (4, 12, 20px)',
      match: (line) => { const m = line.match(/(?:^|[\s;{"'])(?:margin|padding|gap|row-gap|column-gap|inset)(?:-[a-z]+)*\s*:\s*([^;}"']+)/i); return !!m && px(m[1]).some((v) => v > 2 && v % 4 !== 0); } },
    { id: 'RAD-2', files: [STYLE, MARKUP], message: 'corner radius outside the four radius tokens; use var(--radius-*) or the concentric inner radius',
      match: (line) => { const m = line.match(/border(?:-[a-z]+)*-radius\s*:\s*([^;}"']+)/i); return !!m && px(m[1]).some((v) => !allowed.has(v)); } },
    { id: 'RSP-4', files: [STYLE, MARKUP], message: '100vh jumps under mobile browser bars; use 100dvh',
      match: (line) => /\b100vh\b/.test(line) },
    { id: 'MOT-1', files: [STYLE, MARKUP], message: 'transition longer than 300ms feels sluggish; use the motion tokens (150 to 250ms)',
      match: (line) => { const m = line.match(/(?:transition|animation)(?:-duration)?\s*:([^;}"']*)/i); return !!m && !/\binfinite\b/.test(m[1]) && ms(m[1]).some((v) => v > (/drawer|sheet/i.test(line) ? 349 : 300)); } },
    { id: 'ZOM-4', files: [MARKUP], message: 'browser zoom is disabled; remove user-scalable=no and maximum-scale=1',
      match: (line) => /user-scalable\s*=\s*(no|0)\b|maximum-?scale\s*[=:]\s*["'{]?1(\.0+)?(?![\d.])/i.test(line) },
    { id: 'SCR-1', files: [MARKUP], message: 'scroll-jacking library; keep native scrolling',
      match: (line) => /(from\s+|require\(\s*|import\s+|src\s*=\s*)["'][^"']*\b(lenis|locomotive-scroll|smooth-scrollbar|fullpage\.js)\b/i.test(line) },
    { id: 'MOT-2', files: [STYLE, MARKUP], message: 'linear easing on UI movement; use the enter (ease-out) or exit (ease-in) easing',
      match: (line) => /(transition|animation)(-timing-function)?\s*:[^;]*\blinear\b/i.test(line) && !/\binfinite\b/.test(line) },
    { id: 'MOT-3', files: [STYLE, MARKUP], message: 'animating layout properties; animate only transform and opacity',
      match: (line) => /transition(-property)?\s*:[^;]*\b(all|width|height|margin(-[a-z]+)?|padding(-[a-z]+)?|top|left|right|bottom)\b/i.test(line) },
    { id: 'SRF-3', files: [STYLE, MARKUP], message: 'decorative gradient; use flat surfaces and the single accent',
      match: (line) => /\b(linear|radial|conic)-gradient\s*\(/i.test(line) && !/repeating-/.test(line) },
    { id: 'SRF-3', files: [STYLE, MARKUP], message: 'coloured glow or coloured shadow; use the neutral elevation tokens',
      match: (line) => { const m = line.match(/(?:box|text)-shadow\s*:([^;}"']*)/i); return !!m && /\b0\s+0\s+\d+px/.test(m[1]) && [...m[1].matchAll(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi)].some((c) => !neutral(c[0])); } },
    { id: 'TYP-7', files: [STYLE, MARKUP], message: 'justified text or thin weight; left-align text and keep body weight at 400 or more',
      match: (line) => /text-align\s*:\s*justify\b/i.test(line) || /font-weight\s*:\s*(100|200|300|thin|light)\b/i.test(line) },
    { id: 'ICN-1', files: [MARKUP], message: 'emoji used as an icon; use the project\'s SVG icon set',
      match: (line) => /\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F/u.test(line) },
    { id: 'CNT-1', files: [MARKUP], message: 'buzzword copy; say plainly what the product does',
      match: (line) => BUZZ.test(line.replace(/<[^>]*>/g, ' ')) },
    { id: 'FRM-3', files: [MARKUP], message: 'vague action label; use a verb and a noun such as "Save changes"',
      match: (line) => /<(button|Button)\b[^>]*>\s*(OK|Ok|Okay|Submit|Yes|No|Confirm)\s*</.test(line) || /<(a|Link)\b[^>]*>\s*(click here|here|read more)\s*</i.test(line) },
    { id: 'INT-2', files: [MARKUP], message: 'breaks native behaviour (blocked paste, or a link without href); allow paste and use a real <a href>',
      match: (line) => /on[Pp]aste\s*=\s*["{][^"}]*(preventDefault|return false)/.test(line) || /<a\b(?![^>]*\bhref\s*=)[^>]*\b(onClick|@click|on:click)\s*=/.test(line) },
  ];
}

function walk(root, dir, out) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(root, full, out);
    else out.push(relative(root, full).split('\\').join('/'));
  }
  return out;
}

export function scan(root, tokens = null) {
  const rules = scanRules(tokens?.radius);
  const findings = [];
  for (const file of walk(root, root, [])) {
    if (isTest(file) || /(^|\/)tokens\.(css|js)$/.test(file)) continue;
    const applicable = rules.filter((r) => r.files.some((re) => re.test(file)));
    if (!applicable.length) continue;
    const lines = readFileSync(join(root, file), 'utf8').split('\n');
    lines.forEach((line, i) => {
      for (const r of applicable) {
        if (!r.match(line)) continue;
        const near = `${lines[i - 1] || ''}\n${line}`;
        const allow = near.match(new RegExp(`unslop-allow\\s+${r.id}\\b\\s*:?\\s*(.*)`));
        if (allow) { if (!allow[1].replace(/\*\/|-->|}/g, '').trim()) findings.push({ rule: 'ALLOW', path: `${file}:${i + 1}`, message: `unslop-allow ${r.id} needs a reason` }); continue; }
        findings.push({ rule: r.id, path: `${file}:${i + 1}`, message: r.message });
      }
    });
  }
  return findings;
}

export function run(dir, mode = 'check', root = '.') {
  const source = join(dir, 'tokens.json');
  const exists = existsSync(source);
  let tokens = null;
  if (exists) try { tokens = JSON.parse(readFileSync(source, 'utf8')); } catch (e) { return { status: 2, error: `tokens.json is not valid JSON: ${e.message}` }; }
  if (mode === 'scan') { const findings = scan(resolve(root), tokens); return { status: findings.length ? 1 : 0, findings }; }
  if (!exists) return { status: 2, error: `${source} not found` };
  const files = { 'tokens.css': css(tokens), 'tokens.js': js(tokens) };
  if (mode === 'build') {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
    return { status: 0, built: Object.keys(files) };
  }
  const findings = check(tokens);
  for (const [name, text] of Object.entries(files)) {
    const path = join(dir, name);
    if (!existsSync(path) || readFileSync(path, 'utf8') !== text) findings.push({ rule: 'TOK-2', path: name, message: 'out of date with tokens.json; run the build, never edit it by hand' });
  }
  return { status: findings.length ? 1 : 0, findings };
}

function main(argv) {
  const mode = argv.find((a) => ['check', 'build', 'scan'].includes(a)) || 'check';
  const opt = (name, fallback) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : fallback; };
  const r = run(resolve(opt('--dir', 'documentation/design-system')), mode, opt('--root', '.'));
  if (argv.includes('--json')) process.stdout.write(`${JSON.stringify(r, null, 2)}\n`);
  else if (r.error) process.stderr.write(`design-check: ${r.error}\n`);
  else if (r.built) process.stdout.write(`design-check: wrote ${r.built.join(' and ')}\n`);
  else if (!r.findings.length) process.stdout.write(mode === 'scan' ? 'design-check: no design-rule breaches found in code\n' : 'design-check: tokens meet every checked design rule\n');
  else process.stdout.write(`${r.findings.map((f) => `${f.rule}  ${f.path}  ${f.message}`).join('\n')}\ndesign-check: ${r.findings.length} finding(s)\n`);
  process.exit(r.status);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
