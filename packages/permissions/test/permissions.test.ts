import assert from 'node:assert/strict';
import test from 'node:test';
import { hasRight, RIGHTS, ROLE_MATRIX, ROLES, requiresLedgerRedaction } from '../src/index.ts';

test('E-RBAC: unknown roles and unknown rights are denied by default', () => {
  assert.equal(hasRight('guest', 'read_published_reports'), false);
  assert.equal(hasRight('__proto__', 'read_published_reports'), false);
  assert.equal(hasRight('president', 'nonexistent_right'), false);
});

test('E-RBAC: every role and right cell matches ADR-0003', () => {
  assert.equal(ROLES.length, 6);
  assert.equal(RIGHTS.length, 12);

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

  // Vice president (owner, 2026-12-15): approval rights, no money entry, members or settings
  const vp = {
    manage_households: 'read',
    read_household_payment_history: 'yes',
    record_money_create_vouchers: 'no',
    see_ledger: 'yes',
    read_beneficiary_names: 'yes',
    approve_vouchers: 'yes',
    approve_publish_reports: 'yes',
    manage_members: 'no',
    manage_settings: 'no',
    approve_corrections: 'yes',
    setup_mosque_first_president: 'no',
    read_published_reports: 'yes',
  } as const;
  for (const right of RIGHTS) {
    assert.equal(ROLE_MATRIX.vice_president[right], vp[right], right);
  }
  assert.equal(hasRight('vice_president', 'manage_households'), false);
  assert.equal(hasRight('vice_president', 'manage_households', { readOnly: true }), true);
  assert.equal(hasRight('vice_president', 'approve_vouchers'), true);
  assert.equal(hasRight('vice_president', 'approve_vouchers', { isCreator: true }), false);
  assert.equal(hasRight('vice_president', 'manage_members'), false);
  assert.equal(hasRight('vice_president', 'manage_settings'), false);
  assert.equal(requiresLedgerRedaction('vice_president'), false);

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
