#!/usr/bin/env node
// Local pre-push guard (ADR-0013). It can be bypassed; it is a safety net, not enforcement.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Git gives one line per ref: <local ref> <local sha> <remote ref> <remote sha>. A zero remote sha creates the ref.
export function blockedRefs(input) {
  return input.split('\n').filter(Boolean).map((l) => l.split(' ')).filter(([, , remoteRef, remoteSha]) => remoteRef === 'refs/heads/main' && !/^0+$/.test(remoteSha)).map((p) => p[2]);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (blockedRefs(readFileSync(0, 'utf8')).length) {
    console.error('pre-push: direct pushes to main are not allowed. Open a pull request.');
    process.exit(1);
  }
}
