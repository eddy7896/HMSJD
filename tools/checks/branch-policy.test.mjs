// E-BRANCH: topic and hotfix branches into main only (ADR-0013).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { evaluate } from './branch-policy.mjs';

const policy = JSON.parse(readFileSync(new URL('./branch-policy.json', import.meta.url), 'utf8'));
const can = (head, base, changedFiles = []) => evaluate({ head, base, changedFiles }, policy).ok;

test('E-BRANCH-1: allowed names merge into main', () => {
  for (const h of ['feat/api/a-b', 'fix/mobile/a', 'chore/shared/bootstrap', 'feat/public-web/a', 'hotfix/a-b']) assert.ok(can(h, 'main'), h);
});

test('E-BRANCH-2: other names and other targets are refused', () => {
  for (const h of ['main', 'random', 'staging', 'app/api', 'cross/a', 'feat/a', 'feat/nope/a', 'feat/api/Bad_Name', 'hotfix/Bad_Name', 'docs/shared/a']) assert.ok(!can(h, 'main'), h);
  assert.ok(!can('feat/api/a', 'develop'));
});

test('E-BRANCH-3: a branch for one area may not change another app', () => {
  assert.ok(can('feat/api/a', 'main', ['apps/api/a.ts', 'packages/contracts/a.yaml', 'documentation/a.md']));
  assert.ok(!can('feat/api/a', 'main', ['apps/mobile/a.dart']));
  assert.ok(!can('chore/shared/a', 'main', ['apps/api/a.ts']));
  assert.ok(can('chore/shared/a', 'main', ['tools/a.mjs', 'apps/api/pubspec.lock']));
  assert.ok(can('hotfix/a', 'main', ['apps/api/a.ts', 'apps/mobile/a.dart']));
});
