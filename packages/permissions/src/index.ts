/**
 * Role matrix and deny-by-default authorization helpers per ADR-0003.
 */

export const ROLES = ['treasurer', 'president', 'vice_president', 'committee', 'platform_admin', 'public'] as const;
export type Role = (typeof ROLES)[number];

export const RIGHTS = [
  'manage_households',
  'read_household_payment_history',
  'record_money_create_vouchers',
  'see_ledger',
  'read_beneficiary_names',
  'approve_vouchers',
  'approve_publish_reports',
  'manage_members',
  'manage_settings',
  'approve_corrections',
  'setup_mosque_first_president',
  'read_published_reports',
] as const;
export type Right = (typeof RIGHTS)[number];

export type MatrixLevel = 'yes' | 'read' | 'redacted' | 'if_granted' | 'no';

export const ROLE_MATRIX: Readonly<Record<Role, Readonly<Record<Right, MatrixLevel>>>> = {
  treasurer: {
    manage_households: 'yes',
    read_household_payment_history: 'yes',
    record_money_create_vouchers: 'yes',
    see_ledger: 'yes',
    read_beneficiary_names: 'yes',
    approve_vouchers: 'no',
    approve_publish_reports: 'no',
    manage_members: 'no',
    manage_settings: 'no',
    approve_corrections: 'no',
    setup_mosque_first_president: 'no',
    read_published_reports: 'yes',
  },
  president: {
    manage_households: 'read',
    read_household_payment_history: 'yes',
    record_money_create_vouchers: 'no',
    see_ledger: 'yes',
    read_beneficiary_names: 'yes',
    approve_vouchers: 'yes',
    approve_publish_reports: 'yes',
    manage_members: 'yes',
    manage_settings: 'yes',
    approve_corrections: 'yes',
    setup_mosque_first_president: 'no',
    read_published_reports: 'yes',
  },
  vice_president: {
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
  },
  committee: {
    manage_households: 'no',
    read_household_payment_history: 'no',
    record_money_create_vouchers: 'no',
    see_ledger: 'redacted',
    read_beneficiary_names: 'no',
    approve_vouchers: 'if_granted',
    approve_publish_reports: 'no',
    manage_members: 'no',
    manage_settings: 'no',
    approve_corrections: 'no',
    setup_mosque_first_president: 'no',
    read_published_reports: 'yes',
  },
  platform_admin: {
    manage_households: 'no',
    read_household_payment_history: 'no',
    record_money_create_vouchers: 'no',
    see_ledger: 'no',
    read_beneficiary_names: 'no',
    approve_vouchers: 'no',
    approve_publish_reports: 'no',
    manage_members: 'no',
    manage_settings: 'no',
    approve_corrections: 'no',
    setup_mosque_first_president: 'yes',
    read_published_reports: 'yes',
  },
  public: {
    manage_households: 'no',
    read_household_payment_history: 'no',
    record_money_create_vouchers: 'no',
    see_ledger: 'no',
    read_beneficiary_names: 'no',
    approve_vouchers: 'no',
    approve_publish_reports: 'no',
    manage_members: 'no',
    manage_settings: 'no',
    approve_corrections: 'no',
    setup_mosque_first_president: 'no',
    read_published_reports: 'yes',
  },
};

export interface PermissionContext {
  /** Whether a committee member has been granted voucher approval right. */
  canApproveVouchers?: boolean;
  /** Whether the actor created the voucher or transfer being approved. */
  isCreator?: boolean;
  /** Whether a read-only access is requested (e.g. president reading households). */
  readOnly?: boolean;
}

/**
 * Evaluates whether a role holds a right, denying unknown roles or rights by default.
 */
export function hasRight(role: string, right: string, context: PermissionContext = {}): boolean {
  if (!Object.hasOwn(ROLE_MATRIX, role)) {
    return false;
  }
  const row = ROLE_MATRIX[role as Role];
  if (!Object.hasOwn(row, right)) {
    return false;
  }

  const level = row[right as Right];
  if (level === 'no') {
    return false;
  }
  if (right === 'approve_vouchers' && context.isCreator) {
    return false;
  }
  if (level === 'if_granted') {
    return context.canApproveVouchers === true;
  }
  if (level === 'read') {
    return context.readOnly === true;
  }
  return level === 'yes' || level === 'redacted';
}

/**
 * Returns whether ledger responses for the role must strip payer and beneficiary identity.
 */
export function requiresLedgerRedaction(role: string): boolean {
  if (!Object.hasOwn(ROLE_MATRIX, role)) {
    return true;
  }
  return ROLE_MATRIX[role as Role].see_ledger === 'redacted';
}
