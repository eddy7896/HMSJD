import assert from 'node:assert/strict';
import test from 'node:test';
import { hasRight, RIGHTS, ROLE_MATRIX, ROLES, requiresLedgerRedaction } from '../src/index.ts';

test('E-RBAC: unknown roles and unknown rights are denied by default', () => {
  assert.equal(hasRight('guest', 'read_published_reports'), false);
  assert.equal(hasRight('__proto__', 'read_published_reports'), false);
  assert.equal(hasRight('president', 'nonexistent_right'), false);
});

test('E-RBAC: every role and right cell matches ADR-0003', () => {
  assert.equal(ROLES.length, 5);
  assert.equal(RIGHTS.length, 10);

  // Treasurer
  assert.equal(hasRight('treasurer', 'manage_households'), true);
  assert.equal(hasRight('treasurer', 'record_money_create_vouchers'), true);
  assert.equal(hasRight('treasurer', 'approve_vouchers'), false);
  assert.equal(hasRight('treasurer', 'approve_publish_reports'), false);

  // President
  assert.equal(hasRight('president', 'manage_households'), false);
  assert.equal(hasRight('president', 'manage_households', { readOnly: true }), true);
  assert.equal(hasRight('president', 'record_money_create_vouchers'), false);
  assert.equal(hasRight('president', 'approve_vouchers'), true);
  assert.equal(hasRight('president', 'approve_vouchers', { isCreator: true }), false);
  assert.equal(hasRight('president', 'manage_members'), true);

  // Committee
  assert.equal(hasRight('committee', 'read_household_payment_history'), false);
  assert.equal(hasRight('committee', 'read_beneficiary_names'), false);
  assert.equal(hasRight('committee', 'see_ledger'), true);
  assert.equal(requiresLedgerRedaction('committee'), true);
  assert.equal(requiresLedgerRedaction('treasurer'), false);
  assert.equal(hasRight('committee', 'approve_vouchers'), false);
  assert.equal(hasRight('committee', 'approve_vouchers', { canApproveVouchers: true }), true);
  assert.equal(hasRight('committee', 'approve_vouchers', { canApproveVouchers: true, isCreator: true }), false);

  // Platform admin & Public
  assert.equal(hasRight('platform_admin', 'setup_mosque_first_president'), true);
  assert.equal(hasRight('platform_admin', 'see_ledger'), false);
  assert.equal(hasRight('public', 'read_published_reports'), true);
  assert.equal(hasRight('public', 'see_ledger'), false);

  for (const role of ROLES) {
    for (const right of RIGHTS) {
      assert.ok(ROLE_MATRIX[role][right]);
    }
  }
});
