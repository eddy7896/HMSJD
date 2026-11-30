#!/usr/bin/env node
// Branch policy for ADR-0013: topic or hotfix branches into main. Adapted from project-kit 0.6, which has more tiers.
// Usage in CI: node tools/checks/branch-policy.mjs
// Head and base come from GITHUB_HEAD_REF and GITHUB_BASE_REF (or --head and --base), never from the PR title.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const LOCKFILES = new Set(['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'pubspec.lock']);
const KEBAB = '[a-z0-9]+(?:-[a-z0-9]+)*';

export function evaluate({ head, base, changedFiles = [] }, config) {
  const { prod, apps } = config;
  const areas = [...Object.keys(apps), 'shared'];
  const topic = head.match(new RegExp(`^(feat|fix|chore)/([^/]+)/${KEBAB}$`));
  const area = topic && areas.includes(topic[2]) ? topic[2] : null;
  const isHotfix = new RegExp(`^hotfix/${KEBAB}$`).test(head);
  const errors = [];
  if (!area && !isHotfix) errors.push(`branch name is not allowed: ${head}`);
  if (base !== prod) errors.push(`pull requests go into ${prod}, not ${base}`);
  if (area) {
    for (const file of changedFiles) {
      if (LOCKFILES.has(basename(file))) continue;
      const foreign = Object.entries(apps).some(([name, paths]) => name !== area && paths.some((p) => file.startsWith(p)));
      if (foreign) errors.push(`${head} may not change ${file}`);
    }
  }
  return { ok: errors.length === 0, errors };
}

function arg(argv, name, fallback) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : fallback;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const config = JSON.parse(readFileSync(arg(argv, '--config', 'tools/checks/branch-policy.json'), 'utf8'));
  const head = arg(argv, '--head', process.env.GITHUB_HEAD_REF);
  const base = arg(argv, '--base', process.env.GITHUB_BASE_REF);
  if (!head || !base) { console.error('head and base are required (--head/--base or GITHUB_HEAD_REF/GITHUB_BASE_REF)'); process.exit(2); }
  const raw = execFileSync('git', ['diff', '--name-only', `origin/${base}...HEAD`], { encoding: 'utf8' });
  const result = evaluate({ head, base, changedFiles: raw.split('\n').filter(Boolean) }, config);
  for (const e of result.errors) console.log(`error [branch-policy] ${e}`);
  console.log(result.ok ? `branch-policy: ${head} -> ${base} ok` : `branch-policy: ${result.errors.length} errors`);
  process.exit(result.ok ? 0 : 1);
}
