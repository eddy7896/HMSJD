// E-SEC: every commit is scanned, because history in a public repository cannot be reliably taken back.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { scanHistory } from './history-scan.mjs';

const safe = '1+someone@users.noreply.github.com';
const real = ['someone', 'realmail.in'].join('@');
function repo(commits) {
  const root = mkdtempSync(join(tmpdir(), 'hm-hist-'));
  const git = (...a) => execFileSync('git', a, { cwd: root, stdio: 'pipe' });
  git('init', '-q');
  for (const { files = {}, remove = [], email = safe, message = 'm' } of commits) {
    for (const [f, body] of Object.entries(files)) writeFileSync(join(root, f), body);
    for (const f of remove) rmSync(join(root, f));
    git('add', '-A');
    git('-c', 'user.name=t', '-c', `user.email=${email}`, '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', message);
  }
  return root;
}

test('E-SEC-H1: clean history passes', () => {
  assert.deepEqual(scanHistory(repo([{ files: { 'a.txt': 'hello\n' }, message: 'a\n\nCo-Authored-By: X <noreply@anthropic.com>' }])), []);
});
test('E-SEC-H2: a key that was later deleted is still found, and not printed', () => {
  const key = 'AKIA' + 'ABCDEFGHIJKLMNOP';
  const found = scanHistory(repo([{ files: { 'a.txt': `${key}\n` } }, { remove: ['a.txt'] }]));
  assert.ok(found.length);
  assert.ok(!JSON.stringify(found).includes(key));
});
test('E-SEC-H3: a personal author address, or one in a message or file, is found and not printed', () => {
  for (const commit of [{ email: real }, { message: `by ${real}` }, { files: { 'a.txt': `${real}\n` } }]) {
    const found = scanHistory(repo([commit]));
    assert.ok(found.length, JSON.stringify(Object.keys(commit)));
    assert.ok(!JSON.stringify(found).includes(real));
  }
});
