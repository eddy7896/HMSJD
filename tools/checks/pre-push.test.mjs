// E-BRANCH-4: the local hook refuses direct pushes to main (ADR-0013).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blockedRefs } from './pre-push.mjs';

const zero = '0'.repeat(40);
const line = (remoteRef, remoteSha = 'a'.repeat(40), localSha = 'b'.repeat(40)) => `refs/heads/x ${localSha} ${remoteRef} ${remoteSha}`;

test('E-BRANCH-4: updating or deleting main is refused', () => {
  assert.equal(blockedRefs(line('refs/heads/main')).length, 1);
  assert.equal(blockedRefs(line('refs/heads/main', 'a'.repeat(40), zero)).length, 1);
});
test('E-BRANCH-4: creating main once, and other branches, are allowed', () => {
  assert.equal(blockedRefs(line('refs/heads/main', zero)).length, 0);
  assert.equal(blockedRefs(line('refs/heads/chore/shared/a')).length, 0);
});
