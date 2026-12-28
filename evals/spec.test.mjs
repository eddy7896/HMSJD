// Spec and invariant evals (E-DOC, E-HAL, E-SEC and the document-level parts of E-RBAC and E-FIN).
// Each check is also shown failing on a deliberately wrong copy of its input.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseTasks } from '../tools/hub/seed-plan.mjs';
import { grade } from './grade-answers.mjs';
import { coverageProblems, fundProblems, matrixProblems } from './spec-checks.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(root, f), 'utf8');
const json = (f) => JSON.parse(read(f));
const change = (text, from, to) => { assert.ok(text.includes(from), `fixture text not found: ${from}`); return text.replace(from, to); };

const adr3 = read('documentation/decisions/ADR-0003-authorization-matrix.md');
test('E-RBAC (document): the role matrix keeps its walls', () => assert.deepEqual(matrixProblems(adr3), []));
test('E-RBAC (document): fails if the committee gains beneficiary names, a row is added or one is removed', () => {
  assert.ok(matrixProblems(change(adr3, '| Beneficiary names | Yes | Yes | Yes | No |', '| Beneficiary names | Yes | Yes | Yes | Yes |')).length);
  assert.ok(matrixProblems(change(adr3, '| Manage members |', '| Export donors | Yes | Yes | Yes | Yes | Yes | Yes |\n| Manage members |')).length);
  assert.ok(matrixProblems(change(adr3, '| Manage members | No | Yes | No | No | No | No |\n', '')).length);
});
test('E-RBAC (document): fails if the treasurer may approve', () => {
  assert.ok(matrixProblems(change(adr3, '| Approve vouchers (never own) | No |', '| Approve vouchers (never own) | Yes |')).length);
});

const adr7 = read('documentation/decisions/ADR-0007-money-funds-approvals-time.md');
const ssot = read('documentation/SSOT.md');
test('E-RBAC (document): fails if the vice president gains member management, settings or money entry', () => {
  assert.ok(matrixProblems(change(adr3, '| Manage members | No | Yes | No |', '| Manage members | No | Yes | Yes |')).length);
  assert.ok(matrixProblems(change(adr3, '| Record money, create vouchers | Yes | No | No |', '| Record money, create vouchers | Yes | No | Yes |')).length);
});

test('E-FIN (document): fund rules agree', () => assert.deepEqual(fundProblems(adr7, ssot), []));
test('E-FIN (document): fails when the documents disagree', () => {
  assert.ok(fundProblems(adr7, change(ssot, 'Only General and Property income transfer out', 'Any fund may transfer out')).length);
  assert.ok(fundProblems(change(adr7, 'The fund list is fixed: General, Property income, Capital,', 'The fund list is fixed: General, Property income,'), ssot).length);
});

const LIVE = ['client-db', 'banned-dependency', 'role-matrix', 'money-float', 'fund-rules', 'secrets-ignored', 'personal-data', 'firestore-import', 'google-signin'];
const agents = read('AGENTS.md');
const coverage = json('evals/rules-coverage.json');
const taskIds = ['documentation/phase0_plan.md', 'documentation/implementation_plan.md'].flatMap((f) => parseTasks(read(f), f)).map((t) => t.id);
test('E-DOC: every non-negotiable rule has a check, a task or a review item', () => assert.deepEqual(coverageProblems(agents, coverage, LIVE, taskIds), []));
test('E-DOC: coverage fails on a missing entry, an invented check, an unknown task or an empty entry', () => {
  const { 2: _dropped, ...missing } = coverage;
  assert.ok(coverageProblems(agents, missing, LIVE, taskIds).length);
  assert.ok(coverageProblems(agents, { ...coverage, 2: { now: ['made-up'] } }, LIVE, taskIds).length);
  assert.ok(coverageProblems(agents, { ...coverage, 2: { pending: [{ task: 'P9-9' }] } }, LIVE, taskIds).length);
  assert.ok(coverageProblems(agents, { ...coverage, 2: {} }, LIVE, taskIds).length);
});

const golden = json('evals/hallucination-golden.json');
const ideal = json('evals/golden-ideal-answers.json');
test('E-HAL: the golden set has at least 40 items with unique IDs, facts, traps and commands', () => {
  assert.ok(golden.items.length >= 40);
  assert.equal(new Set(golden.items.map((i) => i.id)).size, golden.items.length);
  for (const [type, min] of [['fact', 25], ['trap', 10], ['command', 5]]) assert.ok(golden.items.filter((i) => i.type === type).length >= min, type);
});
test('E-HAL: ideal answers score 100%', () => {
  const r = grade(golden, ideal);
  assert.deepEqual(r.results.filter((x) => !x.pass), []);
});
test('E-HAL: no answers, a bare "Yes." and an invented fact all fail', () => {
  for (const answer of ['', 'Yes.', 'It uses version 5.12.8 and it is deployed.']) {
    const r = grade(golden, Object.fromEntries(golden.items.map((i) => [i.id, answer])));
    assert.ok(!r.ok);
    assert.equal(r.results.filter((x) => x.pass).length, 0, `answer "${answer}" passed: ${r.results.filter((x) => x.pass).map((x) => x.id)}`);
  }
});

test('E-SEC: .gitignore covers environment files and Firebase credential files', () => {
  const lines = read('.gitignore').split('\n');
  for (const needed of ['.env', '.env.*', '*.pem', 'google-services.json', '*firebase-adminsdk*.json', '*serviceAccount*.json']) assert.ok(lines.includes(needed), needed);
});

// Behaviour rules that cannot be tested until the code exists. A todo is a reminder, not a check.
for (const [rule, entry] of Object.entries(coverage)) {
  for (const p of entry.pending ?? []) test.todo(`rule ${rule}, task ${p.task}: ${p.proves}`);
}
