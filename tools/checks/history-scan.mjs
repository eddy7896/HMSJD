#!/usr/bin/env node
// Secret and personal-data scan of every commit: authors, committers, messages and added lines (G8, ADR-0013).
// Matched values are never printed. Pattern matching only: it does not find names or text in images.
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KEY_PATTERNS } from './drift-check.mjs';
import { hasPersonalData } from './project-rules.mjs';

export function scanHistory(root) {
  const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const findings = [];
  for (const sha of git('rev-list', '--all').split('\n').filter(Boolean)) {
    const short = sha.slice(0, 7);
    const [author, committer, ...message] = git('show', '-s', '--format=%ae%n%ce%n%B', sha).split('\n');
    if (hasPersonalData(author)) findings.push(`${short}: author address is not a no-reply address`);
    if (hasPersonalData(committer)) findings.push(`${short}: committer address is not a no-reply address`);
    const added = git('show', '--format=', '--diff-merges=first-parent', '--unified=0', sha).split('\n').filter((l) => l.startsWith('+') && !l.startsWith('+++'));
    for (const [where, lines] of [['message', message], ['added lines', added]]) {
      if (lines.some((l) => KEY_PATTERNS.some((r) => r.test(l)))) findings.push(`${short}: key-like string in ${where}`);
      if (lines.some((l) => hasPersonalData(l.replace(/^\+/, '')))) findings.push(`${short}: email address or mobile number in ${where}`);
    }
  }
  return findings;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const findings = scanHistory(process.cwd());
  for (const f of findings) console.log(`error [history-scan] ${f}`);
  console.log(`history-scan: ${findings.length} findings`);
  process.exit(findings.length ? 1 : 0);
}
