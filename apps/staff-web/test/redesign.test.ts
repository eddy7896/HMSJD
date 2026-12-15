import assert from 'node:assert/strict';
import test from 'node:test';
import { toneForStatus } from '../src/components/tone.ts';

test('status tones: a rejection wins over "paid"; waiting is not success; every status keeps a word elsewhere', () => {
  assert.equal(toneForStatus('rejected_paid_flagged'), 'bad');
  assert.equal(toneForStatus('awaiting_approval'), 'wait');
  assert.equal(toneForStatus('waiting'), 'wait');
  assert.equal(toneForStatus('approved'), 'ok');
  assert.equal(toneForStatus('synced'), 'ok');
  assert.equal(toneForStatus('needs_attention'), 'bad');
  assert.equal(toneForStatus('draft'), 'plain');
});
