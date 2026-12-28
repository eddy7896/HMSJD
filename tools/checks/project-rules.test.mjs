// Each project rule is shown passing on good input and failing on deliberately bad input.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { runDrift } from './drift-check.mjs';
import { runProjectRules } from './project-rules.mjs';

function project(files) {
  const root = mkdtempSync(join(tmpdir(), 'hm-rules-'));
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), body);
  }
  return root;
}
const hits = (files, id, config = {}) => runProjectRules(project(files), config).filter((f) => f.id === id).length;
const bad = (id, files, config) => assert.ok(hits(files, id, config) > 0, `${id} should fail: ${JSON.stringify(files)}`);
const good = (id, files, config) => assert.equal(hits(files, id, config), 0, `${id} should pass: ${JSON.stringify(files)}`);

const adr = (n, status = 'Accepted (2026-01-01, owner)', extra = '\n## Enforcement\n| Rule | Check |\n|---|---|\n| a | b |\n') => [`documentation/decisions/ADR-000${n}-x.md`, `# ADR-000${n}\n\n- **Status:** ${status}\n${extra}`];

test('adr-integrity: status, enforcement and numbering', () => {
  good('adr-integrity', Object.fromEntries([adr(1), adr(2)]));
  bad('adr-integrity', Object.fromEntries([adr(1, 'maybe')]));
  bad('adr-integrity', Object.fromEntries([adr(1, 'Accepted (x)', '')]));
  bad('adr-integrity', Object.fromEntries([adr(1), adr(3)]));
});

test('rule-links: cited ADRs and eval IDs must exist', () => {
  const base = { ...Object.fromEntries([adr(1)]), 'documentation/eval_plan.md': '| E-TEN | x |\n' };
  good('rule-links', { ...base, 'documentation/a.md': 'ADR-0001 and E-TEN\n' });
  bad('rule-links', { ...base, 'documentation/a.md': 'ADR-0099\n' });
  bad('rule-links', { ...base, 'documentation/a.md': 'E-NOPE\n' });
});

test('glossary-dup: a term defined twice', () => {
  good('glossary-dup', { 'documentation/glossary.md': '| Term | Meaning |\n|---|---|\n| Fund | a |\n' });
  bad('glossary-dup', { 'documentation/glossary.md': '| Term | Meaning |\n|---|---|\n| Fund | a |\n| *fund* | b |\n' });
});

test('stale-term: a replaced claim outside its allowed documents', () => {
  const config = { staleTerms: [{ term: 'must be private', reason: 'ADR-0013', allowIn: ['documentation/old.md'] }] };
  bad('stale-term', { 'documentation/a.md': 'It must be private.\n' }, config);
  good('stale-term', { 'documentation/old.md': 'It must be private.\n' }, config);
});

const tasks = '| ID | Task | Size | Acceptance | Status |\n|---|---|---|---|---|\n| P1-1 | a | S | x | todo |\n';
const hub = (ids, readAt = '2026-01-01', status = 'todo') => ({
  'documentation/implementation_plan.md': tasks,
  'documentation/hub/data/plan.json': JSON.stringify({ items: ids.map((id) => ({ id, status })) }),
  'documentation/hub/data/git.json': JSON.stringify({ readAt }),
});

test('hub-fresh: IDs, duplicates, statuses and the git read date', () => {
  const config = { now: '2026-01-02' };
  good('hub-fresh', hub(['P1-1']), config);
  bad('hub-fresh', hub([]), config);
  bad('hub-fresh', hub(['P1-1', 'P1-1']), config);
  bad('hub-fresh', hub(['P1-1', 'P9-9']), config);
  bad('hub-fresh', hub(['P1-1'], '2026-01-01', 'done'), config);
  bad('hub-fresh', hub(['P1-1'], '2025-01-01'), config);
});

test('client-db: a client app must not depend on a database library', () => {
  good('client-db', { 'apps/api/package.json': '{"dependencies":{"pg":"1","kysely":"1"}}' });
  bad('client-db', { 'apps/public-web/package.json': '{"dependencies":{"pg":"1"}}' });
  bad('client-db', { 'apps/mobile/pubspec.yaml': 'dependencies:\n  postgres: ^3.0.0\n' });
});

test('firestore-import: no Firebase data products in code', () => {
  good('firestore-import', { 'apps/api/a.ts': "import { getAuth } from 'firebase-admin/auth';\n" });
  bad('firestore-import', { 'apps/api/a.ts': "import { getFirestore } from 'firebase-admin/firestore';\n" });
  good('firestore-import', { 'apps/staff-web/a.ts': "import { getAuth } from 'firebase/auth';\n" });
  bad('firestore-import', { 'apps/staff-web/a.ts': "import { getAnalytics } from 'firebase/analytics';\n" });
  bad('firestore-import', { 'apps/staff-web/a.tsx': "import { getStorage } from 'firebase/storage';\n" });
  bad('firestore-import', { 'apps/api/a.ts': "import { getDatabase } from 'firebase-admin/database';\n" });
  bad('firestore-import', { 'apps/api/a.ts': 'const db = admin.firestore();\n' });
  bad('firestore-import', { 'apps/mobile/lib/a.dart': "import 'package:cloud_firestore/cloud_firestore.dart';\n" });
});

test('google-signin: sign-in is by phone code only (ADR-0023)', () => {
  good('google-signin', { 'apps/staff-web/a.ts': "import { PhoneAuthProvider } from '@firebase/auth';\n" });
  good('google-signin', { 'apps/mobile/lib/a.dart': "import 'package:firebase_auth/firebase_auth.dart';\n" });
  bad('google-signin', { 'apps/staff-web/a.ts': "import { GoogleAuthProvider } from 'firebase/auth';\n" });
  bad('google-signin', { 'apps/staff-web/a.tsx': 'const p = new GoogleAuthProvider();\n' });
  bad('google-signin', { 'apps/staff-web/a.ts': 'await signInWithPopup(auth, provider);\n' });
  bad('google-signin', { 'apps/staff-web/a.ts': 'await signInWithRedirect(auth, provider);\n' });
  bad('google-signin', { 'apps/mobile/lib/a.dart': 'final c = GoogleAuthProvider.credential(idToken: t);\n' });
  bad('google-signin', { 'apps/mobile/lib/a.dart': "import 'package:google_sign_in/google_sign_in.dart';\n" });
  bad('google-signin', { 'packages/x/a.ts': 'const g = GoogleAuthProvider.credential(token);\n' });
  bad('google-signin', { 'apps/staff-web/a.ts': "import {\n  GoogleAuthProvider,\n} from 'firebase/auth';\n" });
  bad('google-signin', { 'apps/staff-web/a.ts': "import { signInWithPopup } from 'firebase/auth';\n" });
  bad('google-signin', { 'apps/staff-web/a.ts': 'const f = signInWithPopup;\n' });
  bad('google-signin', { 'apps/staff-web/a.ts': 'type T = typeof GoogleAuthProvider;\n' });
  bad('google-signin', { 'apps/staff-web/a.js': "const { GoogleAuthProvider } = require('firebase/auth');\n" });
  bad('google-signin', { 'apps/staff-web/a.ts': "const p = new OAuthProvider('google.com');\n" });
  bad('google-signin', { 'apps/staff-web/a.tsx': "import { GoogleLogin } from '@react-oauth/google';\n" });
  good('google-signin', { 'apps/staff-web/a.ts': "// no GoogleAuthProvider here\nconst p = new PhoneAuthProvider(auth);\n" });
  good('google-signin', { 'apps/staff-web/test/firebase_auth.test.ts': 'const banned = /GoogleAuthProvider|signInWithPopup/;\n' });
  bad('google-signin', { 'apps/staff-web/test/other.test.ts': 'const banned = /GoogleAuthProvider|signInWithPopup/;\n' });
});

test('money-float: money is never a floating point value', () => {
  good('money-float', { 'apps/api/a.sql': 'amount_paise bigint not null,\n', 'apps/mobile/a.dart': 'final int amountPaise;\ndouble width = 2;\n' });
  bad('money-float', { 'apps/api/a.sql': 'amount_paise double precision,\n' });
  bad('money-float', { 'apps/api/b.sql': 'balance real,\n' });
  bad('money-float', { 'apps/mobile/a.dart': 'final double amount;\n' });
  bad('money-float', { 'apps/api/a.ts': 'const amount = parseFloat(input);\n' });
});

test('rtl-physical: no left or right in layout code', () => {
  good('rtl-physical', { 'apps/mobile/a.dart': 'EdgeInsetsDirectional.only(start: 8);\n', 'apps/public-web/a.css': 'margin-inline-start: 8px;\n' });
  bad('rtl-physical', { 'apps/mobile/a.dart': 'EdgeInsets.only(left: 8);\n' });
  bad('rtl-physical', { 'apps/mobile/b.dart': 'alignment: Alignment.centerLeft,\n' });
  bad('rtl-physical', { 'apps/public-web/a.css': 'padding-right: 8px;\n' });
});

// Fake personal data is assembled at run time so this file does not trip the scan itself.
const email = ['someone', 'realmail.in'].join('@');
const phone = ['98765', '43210'].join('');

test('personal-data: no email address or Indian mobile number in the repository', () => {
  good('personal-data', { 'a.md': `write to ${['a', 'example.com'].join('@')}; amount 1234567; mermaid@11.4.1\n` });
  bad('personal-data', { 'a.md': `write to ${email}\n` });
  bad('personal-data', { 'apps/api/seed.json': `{"phone":"${phone}"}\n` });
  bad('personal-data', { 'a.md': `call +91 ${phone}\n` });
});

test('personal-data: the matched value is never printed', () => {
  const out = JSON.stringify(runProjectRules(project({ 'a.md': `${email} ${phone}\n` }), {}));
  assert.ok(!out.includes(email) && !out.includes(phone));
});

test('secret scan covers files that are not yet committed', () => {
  const key = 'AKIA' + 'ABCDEFGHIJKLMNOP';
  const root = project({ '.gitignore': '.env\nignored.txt\n', 'new.txt': key, 'ignored.txt': 'x' });
  execFileSync('git', ['init', '-q'], { cwd: root });
  assert.ok(runDrift(root).some((f) => f.id === 'secrets-ignored' && f.at === 'new.txt'));
});
