import assert from 'node:assert/strict';
import test from 'node:test';
import { addPaise, subtractPaise, toNonNegativePaise, toPaise } from '../src/domain/money.ts';

test('E-FIN base: toPaise accepts safe integers and rejects floats and non-numbers', () => {
  assert.equal(toPaise(0), 0);
  assert.equal(toPaise(10050), 10050);
  assert.equal(toPaise(-250), -250);

  for (const bad of [10.5, 0.1, Number.NaN, Number.POSITIVE_INFINITY, '100', null, undefined, {}]) {
    assert.throws(() => toPaise(bad), RangeError);
  }
});

test('E-FIN base: toNonNegativePaise rejects negative values and arithmetic preserves integer paise', () => {
  assert.throws(() => toNonNegativePaise(-1), RangeError);
  const a = toNonNegativePaise(500);
  const b = toNonNegativePaise(250);
  assert.equal(addPaise(a, b), 750);
  assert.equal(subtractPaise(a, b), 250);
});
