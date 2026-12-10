import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { createErrorEnvelope } from '../src/index.ts';

test('E-API: OpenAPI contract defines /api/v1/health, ErrorEnvelope, and IdempotencyKey', () => {
  const spec = JSON.parse(readFileSync(resolve('openapi.json'), 'utf8'));
  assert.equal(spec.openapi, '3.1.0');
  assert.ok(spec.paths['/api/v1/health']?.get);
  assert.ok(spec.components?.schemas?.ErrorEnvelope);
  assert.ok(spec.components?.parameters?.IdempotencyKey);
  assert.deepEqual(spec.components.schemas.ErrorEnvelope.required, ['code', 'requestId']);
});

test('E-API: createErrorEnvelope returns ADR-0005 error shape', () => {
  assert.deepEqual(createErrorEnvelope('AUTH_REQUIRED', 'req-123'), {
    code: 'AUTH_REQUIRED',
    requestId: 'req-123',
  });
  assert.deepEqual(createErrorEnvelope('VALIDATION_FAILED', 'req-456', { field: 'amountPaise' }), {
    code: 'VALIDATION_FAILED',
    requestId: 'req-456',
    details: { field: 'amountPaise' },
  });
});
