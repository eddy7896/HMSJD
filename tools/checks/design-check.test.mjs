// E-DS: the design check passes on the real tokens and fails on bad input.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { check, run, scan } from './design-check.mjs';

const dir = 'documentation/design-system';
const tokens = () => JSON.parse(readFileSync(`${dir}/tokens.json`, 'utf8'));

test('real tokens pass and generated files are current', () => {
  assert.deepEqual(run(dir).findings, []);
});

test('low contrast text fails', () => {
  const t = tokens();
  t.color.light['text-secondary'] = '#b0b0b0';
  assert.ok(check(t).some((f) => f.rule === 'SRF-1'));
});

test('a touch target under 48 fails', () => {
  const t = tokens();
  t.size['target-min'] = 44;
  assert.ok(check(t).some((f) => f.rule === 'SPC-3'));
});

test('the code scan flags a breach', () => {
  const root = mkdtempSync(join(tmpdir(), 'ds-'));
  try {
    writeFileSync(join(root, 'bad.css'), '.a { height: 100vh; }\n');
    assert.ok(scan(root, tokens()).some((f) => f.rule === 'RSP-4'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
