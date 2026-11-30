// E-TOOL: the Node and pnpm versions agree everywhere they are set, and the format and lint commands fail on bad code.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

const read = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : '');

function files() {
  const dir = '.github/workflows';
  return {
    nvmrc: read('.nvmrc'),
    pkg: JSON.parse(read('package.json')),
    workflows: Object.fromEntries(readdirSync(dir).map((name) => [name, read(join(dir, name))])),
  };
}

function problems({ nvmrc, pkg, workflows }) {
  const out = [];
  const node = nvmrc.trim();
  if (!/^\d+\.\d+\.\d+$/.test(node)) return ['.nvmrc must name one exact Node version'];
  const range = `>=${node} <${Number(node.split('.')[0]) + 1}`;
  if (pkg.engines?.node !== range) out.push(`package.json engines.node must be "${range}"`);
  const pnpm = pkg.packageManager?.match(/^pnpm@(\d+\.\d+\.\d+)$/)?.[1];
  if (!pnpm) out.push('package.json packageManager must pin one exact pnpm version');
  for (const [name, text] of Object.entries(workflows)) {
    for (const [, version] of text.matchAll(/node-version:\s*['"]?([^'"\s]+)/g)) {
      if (version !== node) out.push(`${name}: Node ${version} differs from .nvmrc ${node}`);
    }
    // A job that runs the checks needs the pinned tools and exactly the locked packages.
    for (const job of text.split(/^  (?=[A-Za-z0-9_-]+:$)/m)) {
      const check = job.search(/- run: npm run check(?![:\w-])|- run: npm run (check:drift:strict|eval|test:checks)/);
      if (check < 0) continue;
      const before = job.slice(0, check);
      if (!before.includes(`- run: npm install -g pnpm@${pnpm}\n`)) out.push(`${name}: install pnpm@${pnpm} before the checks`);
      if (!before.includes('- run: pnpm install --frozen-lockfile\n')) out.push(`${name}: install from the lockfile before the checks`);
    }
  }
  return out;
}

test('E-TOOL: Node and pnpm versions agree', () => assert.deepEqual(problems(files()), []));

test('E-TOOL: fails on a different Node version, an unpinned pnpm or a missing lockfile install', () => {
  const good = files();
  const edit = (change) => {
    const copy = structuredClone(good);
    change(copy);
    return problems(copy);
  };
  assert.ok(edit((f) => { f.nvmrc = '26\n'; }).length);
  assert.ok(edit((f) => { f.pkg.engines.node = '>=20'; }).length);
  assert.ok(edit((f) => { f.pkg.packageManager = 'pnpm@^12'; }).length);
  assert.ok(edit((f) => { f.workflows['ci.yml'] = f.workflows['ci.yml'].replace(good.nvmrc.trim(), '20.20.2'); }).length);
  assert.ok(edit((f) => { f.workflows['ci.yml'] = f.workflows['ci.yml'].replace('- run: pnpm install --frozen-lockfile\n', ''); }).length);
});

// Runs the real command from package.json on one sample file, with the real configuration.
function runScript(script, source) {
  const biome = resolve('node_modules/.bin/biome');
  assert.ok(existsSync(biome), 'Biome is not installed; run pnpm install');
  const dir = mkdtempSync(join(tmpdir(), 'tool-'));
  try {
    copyFileSync('biome.json', join(dir, 'biome.json'));
    mkdirSync(join(dir, 'packages/sample'), { recursive: true });
    writeFileSync(join(dir, 'packages/sample/sample.ts'), source);
    const command = JSON.parse(read('package.json')).scripts[script].split(' ');
    assert.equal(command.shift(), 'biome');
    return spawnSync(biome, command, { cwd: dir, encoding: 'utf8' }).status;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('E-TOOL: format check passes tidy code and fails untidy code', () => {
  assert.equal(runScript('format:check', 'export const total = 1;\n'), 0);
  assert.notEqual(runScript('format:check', 'export   const total=1\n'), 0);
});

test('E-TOOL: lint passes clean code and fails a lint error', () => {
  assert.equal(runScript('lint', 'export const total = 1;\n'), 0);
  assert.notEqual(runScript('lint', 'export function run() {\n  debugger;\n}\n'), 0);
});
