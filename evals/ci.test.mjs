// E-CI: CI runs every required job with the same commands as a developer.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const REQUIRED = { 'branch-policy': 'node tools/checks/branch-policy.mjs', checks: 'npm run check', 'secret-scan': 'node tools/checks/history-scan.mjs' };

function ciProblems(yml) {
  const jobs = yml.split(/^jobs:$/m)[1] ?? '';
  const problems = [];
  for (const [job, command] of Object.entries(REQUIRED)) {
    const body = jobs.split(new RegExp(`^  ${job}:$`, 'm'))[1]?.split(/^  [A-Za-z0-9_-]+:$/m)[0];
    if (!body) problems.push(`job missing: ${job}`);
    else if (!body.split('\n').some((l) => l.trim() === `- run: ${command}`)) problems.push(`job ${job} does not run: ${command}`);
    else if (/continue-on-error|\|\| true/.test(body)) problems.push(`job ${job} ignores failures`);
  }
  for (const [, ref] of yml.matchAll(/uses:\s*\S+@(\S+)/g)) if (!/^[0-9a-f]{40}$/.test(ref)) problems.push(`action not pinned to a commit: ${ref}`);
  return problems;
}

const ci = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
test('E-CI: required jobs run their commands and actions are pinned', () => assert.deepEqual(ciProblems(ci), []));
test('E-CI: fails on a missing job, a changed command, ignored failures or an unpinned action', () => {
  assert.ok(ciProblems(ci.replace('  secret-scan:', '  other:')).length);
  assert.ok(ciProblems(ci.replace('- run: npm run check\n', '- run: echo ok\n')).length);
  assert.ok(ciProblems(ci.replace('- run: npm run check\n', '- run: npm run check\n        continue-on-error: true\n')).length);
  assert.ok(ciProblems(ci.replace(/@[0-9a-f]{40}/, '@v7')).length);
});
