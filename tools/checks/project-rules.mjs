#!/usr/bin/env node
// Project rules: drift checks 10, 12 to 16 and this project's own rules. Zero dependencies.
// Each rule names the guardrail or ADR it enforces. Matched personal data is never printed.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { parseTasks } from '../hub/seed-plan.mjs';

const SKIP = new Set(['.git', 'node_modules', 'dist', 'build', '.next', 'coverage', 'vendor', '.dart_tool']);
const MAX = 1024 * 1024;

function walk(root, dir = root, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(root, full, out);
    else out.push(relative(root, full).split('\\').join('/'));
  }
  return out;
}

// Committed and not-yet-committed files, leaving out ignored ones.
export function repoFiles(root) {
  try {
    return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').filter(Boolean);
  } catch {
    return walk(root);
  }
}

const read = (root, f) => readFileSync(join(root, f), 'utf8');
const textOf = (root, f) => {
  const full = join(root, f);
  if (!existsSync(full) || !statSync(full).isFile() || statSync(full).size > MAX) return null;
  const buf = readFileSync(full);
  return buf.includes(0) ? null : buf.toString('utf8');
};
const docs = (root) => walk(root).filter((f) => f === 'AGENTS.md' || (f.startsWith('documentation/') && f.endsWith('.md')));
const codeFiles = (root, ext) => walk(root).filter((f) => /^(apps|packages)\//.test(f) && ext.test(f));

function eachLine(root, files, fn) {
  for (const f of files) {
    const text = textOf(root, f);
    if (text !== null) text.split('\n').forEach((line, i) => fn(line, f, i + 1));
  }
}

// ADR integrity (ADR-0014)
function adrIntegrity(root, add) {
  const files = walk(root).filter((f) => /^documentation\/decisions\/ADR-\d{4}-.*\.md$/.test(f)).sort();
  files.forEach((f, i) => {
    const n = Number(basename(f).slice(4, 8));
    if (n !== i + 1) add('error', 'adr-integrity', `ADR numbers must be unique and sequential; expected ${i + 1}, found ${n}`, f);
    const text = read(root, f);
    const status = text.match(/\*\*Status:\*\*\s*(.+)/)?.[1] ?? '';
    if (!/^(Proposed|Accepted|Superseded|Deprecated)\b/.test(status)) add('error', 'adr-integrity', 'missing or unknown status', f);
    if (status.startsWith('Accepted')) {
      const section = text.split(/^## Enforcement$/m)[1]?.split(/^## /m)[0] ?? '';
      if (section.split('\n').filter((l) => l.startsWith('|')).length < 3) add('error', 'adr-integrity', 'accepted ADR names no enforcement', f);
    }
  });
}

// Every cited ADR and eval ID exists
function ruleLinks(root, add) {
  const adrs = new Set(walk(root).map((f) => f.match(/^documentation\/decisions\/(ADR-\d{4})-/)?.[1]).filter(Boolean));
  const plan = 'documentation/eval_plan.md';
  const evals = new Set(existsSync(join(root, plan)) ? [...read(root, plan).matchAll(/^\|\s*((?:E-[A-Z0-9]+)(?:,\s*E-[A-Z0-9]+)*)\s*\|/gm)].flatMap((m) => m[1].split(/,\s*/)) : []);
  for (const f of docs(root).filter((d) => !d.startsWith('documentation/templates/') && !d.startsWith('documentation/task_runs/'))) {
    const text = read(root, f);
    for (const id of new Set(text.match(/\bADR-\d{4}\b/g) ?? [])) if (!adrs.has(id)) add('error', 'rule-links', `cited ADR does not exist: ${id}`, f);
    for (const id of new Set(text.match(/\bE-[A-Z][A-Z0-9]+\b/g) ?? [])) if (id !== 'E-ID' && !evals.has(id)) add('error', 'rule-links', `cited eval is not in the eval plan: ${id}`, f);
  }
}

function glossaryDup(root, add) {
  const f = 'documentation/glossary.md';
  if (!existsSync(join(root, f))) return;
  const seen = new Set();
  for (const [, cell] of read(root, f).matchAll(/^\|\s*([^|]+?)\s*\|/gm)) {
    const term = cell.replace(/\*/g, '').toLowerCase();
    if (term === 'term' || /^[-: ]+$/.test(term)) continue;
    if (seen.has(term)) add('warning', 'glossary-dup', `term defined twice: ${term}`, f);
    seen.add(term);
  }
}

function staleTerms(root, config, add) {
  for (const { term, reason, allowIn = [] } of config.staleTerms ?? []) {
    for (const f of docs(root)) {
      if (!allowIn.includes(f) && read(root, f).toLowerCase().includes(term.toLowerCase())) add('error', 'stale-term', `replaced term "${term}" (${reason})`, f);
    }
  }
}

// Project Hub data agrees with the plan
function hubFresh(root, config, add) {
  const dir = 'documentation/hub/data';
  if (!existsSync(join(root, dir, 'plan.json'))) return;
  const planned = walk(root).filter((f) => /^documentation\/(implementation_plan|phase\d+_plan)\.md$/.test(f)).flatMap((f) => parseTasks(read(root, f), f));
  const items = JSON.parse(read(root, `${dir}/plan.json`)).items;
  const at = `${dir}/plan.json`;
  const ids = items.map((t) => t.id);
  if (new Set(ids).size !== ids.length) add('error', 'hub-fresh', 'duplicate task ID on the hub', at);
  for (const t of planned) {
    const item = items.find((i) => i.id === t.id);
    if (!item) add('error', 'hub-fresh', `task missing from the hub: ${t.id}`, at);
    else if (item.status !== t.status) add('error', 'hub-fresh', `status differs for ${t.id}: plan ${t.status}, hub ${item.status}`, at);
  }
  for (const id of ids) if (!planned.some((t) => t.id === id)) add('error', 'hub-fresh', `hub task not in the plan: ${id}`, at);
  const gitFile = `${dir}/git.json`;
  const readAt = existsSync(join(root, gitFile)) ? Date.parse(JSON.parse(read(root, gitFile)).readAt) : NaN;
  const age = (Date.parse(config.now ?? new Date().toISOString()) - readAt) / 86400000;
  if (!(age <= (config.hubMaxAgeDays ?? 7))) add('warning', 'hub-fresh', 'git facts on the hub are old or undated', gitFile);
}

// G5, ADR-0004: no database library in a client app
function clientDb(root, add) {
  for (const f of walk(root).filter((x) => /^apps\/public-web\/(.*\/)?package\.json$/.test(x))) {
    const pkg = JSON.parse(read(root, f));
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    for (const d of ['pg', 'postgres', 'kysely']) if (deps.includes(d)) add('error', 'client-db', `client depends on a database library: ${d}`, f);
  }
  eachLine(root, walk(root).filter((x) => /^apps\/mobile\/(.*\/)?pubspec\.yaml$/.test(x)), (line, f) => {
    const m = line.match(/^\s+(postgres|mysql1|mysql_client)\s*:/);
    if (m) add('error', 'client-db', `client depends on a database library: ${m[1]}`, f);
  });
}

// ADR-0002, ADR-0004: Firebase is for sign-in only
function firestoreImport(root, add) {
  const pattern = /firebase-admin\/(firestore|database|storage)|firebase\/(firestore|database|storage|analytics)|package:(cloud_firestore|firebase_database|firebase_storage)\/|\badmin\.(firestore|database|storage)\s*\(/;
  eachLine(root, codeFiles(root, /\.(ts|tsx|js|mjs|dart)$/), (line, f, n) => {
    if (pattern.test(line)) add('error', 'firestore-import', `Firebase data product used on line ${n}`, f);
  });
}

// ADR-0023, ADR-0002: sign-in is by phone code only; no Google or other OAuth sign-in
function googleSignin(root, add) {
  // Bare tokens on any non-comment line, so multi-line imports, references and require() are caught.
  const pattern = /\bGoogleAuthProvider\b|\bsignInWith(Popup|Redirect)\b|\bOAuthProvider\s*\(\s*['"]google\.com|@react-oauth\/google|package:google_sign_in\/|\bGoogleSignIn\s*\(/;
  // The only exception: the staff-web test that proves these names are banned and names them in a regex.
  const exempt = 'apps/staff-web/test/firebase_auth.test.ts';
  const files = codeFiles(root, /\.(ts|tsx|js|mjs|dart)$/).filter((f) => f !== exempt);
  eachLine(root, files, (line, f, n) => {
    if (/^\s*(\/\/|\/\*|\*)/.test(line)) return;
    if (pattern.test(line)) add('error', 'google-signin', `Google or pop-up sign-in used on line ${n}; sign-in is by phone code only`, f);
  });
}

// G6, ADR-0007: money is integer paise
function moneyFloat(root, add) {
  const money = '(?:amount|paise|balance|price|fee|pledge|total|threshold)';
  const patterns = [
    new RegExp(`\\b(?:double|float|num)\\??\\s+\\w*${money}`, 'i'),
    new RegExp(`${money}\\w*"?\\s*:?\\s+(?:real|double precision|double|float\\d?)\\b`, 'i'),
    new RegExp(`${money}.*\\b(?:parseFloat|toDouble|double\\.parse)\\b|\\b(?:parseFloat|toDouble|double\\.parse)\\b.*${money}`, 'i'),
  ];
  eachLine(root, codeFiles(root, /\.(ts|tsx|js|mjs|dart|sql)$/), (line, f, n) => {
    if (patterns.some((p) => p.test(line))) add('error', 'money-float', `floating point money on line ${n}`, f);
  });
}

// ADR-0009: right-to-left safe layout
function rtlPhysical(root, add) {
  const dart = /EdgeInsets\.only\([^)]*\b(left|right)\s*:|Alignment\.(center|top|bottom)(Left|Right)|Positioned\([^)]*\b(left|right)\s*:|TextAlign\.(left|right)\b/;
  const css = /\b(margin|padding|border)-(left|right)\b|text-align\s*:\s*(left|right)\b/;
  eachLine(root, walk(root).filter((f) => /^apps\/mobile\/.*\.dart$/.test(f)), (line, f, n) => { if (dart.test(line)) add('error', 'rtl-physical', `physical direction on line ${n}`, f); });
  eachLine(root, walk(root).filter((f) => /^apps\/public-web\/.*\.(css|scss|tsx)$/.test(f)), (line, f, n) => { if (css.test(line)) add('error', 'rtl-physical', `physical direction on line ${n}`, f); });
}

// G8, ADR-0013: the repository is public
const EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/g;
const ALLOWED_EMAIL = /@(?:[A-Za-z0-9-]+\.)?example\.(?:com|org|net)$|^noreply@|@users\.noreply\.github\.com$/i;
const MOBILE = /(?<![\w.])(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?![\w.])/;
const hasEmail = (text) => (text.match(EMAIL) ?? []).some((m) => !ALLOWED_EMAIL.test(m));
export const hasPersonalData = (text) => hasEmail(text) || MOBILE.test(text);

function personalData(root, add) {
  eachLine(root, repoFiles(root), (line, f, n) => {
    if (hasEmail(line)) add('error', 'personal-data', `email address on line ${n}`, f);
    if (MOBILE.test(line)) add('error', 'personal-data', `possible Indian mobile number on line ${n}`, f);
  });
}

export function runProjectRules(root, config = {}) {
  const findings = [];
  const add = (severity, id, message, at) => findings.push({ severity, id, message, at });
  adrIntegrity(root, add);
  ruleLinks(root, add);
  glossaryDup(root, add);
  staleTerms(root, config, add);
  hubFresh(root, config, add);
  clientDb(root, add);
  firestoreImport(root, add);
  googleSignin(root, add);
  moneyFloat(root, add);
  rtlPhysical(root, add);
  personalData(root, add);
  return findings;
}
