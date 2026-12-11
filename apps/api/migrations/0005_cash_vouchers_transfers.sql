-- P2-1, P2-2, P2-5: Cash counts, vouchers, approvals, and fund transfers (ADR-0001, ADR-0003, ADR-0006, ADR-0007).
-- Forward-only migration.

CREATE TABLE IF NOT EXISTS cash_count (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES institution(id),
  fund_id uuid NOT NULL REFERENCES fund(id),
  source_kind text NOT NULL CHECK (source_kind IN ('jummah', 'golak')),
  total_paise bigint NOT NULL CHECK (total_paise > 0),
  recorder_user_id uuid NOT NULL REFERENCES app_user(id),
  recorder_name text NOT NULL,
  witness_1_name text NOT NULL,
  witness_2_name text NOT NULL,
  denominations jsonb NOT NULL,
  business_date date NOT NULL,
  ledger_entry_id uuid NOT NULL REFERENCES ledger_entry(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS voucher (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES institution(id),
  fund_id uuid NOT NULL REFERENCES fund(id),
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  purpose text NOT NULL,
  is_welfare boolean NOT NULL DEFAULT false,
  beneficiary_name text NULL,
  bill_photo_ref text NOT NULL,
  paid boolean NOT NULL DEFAULT false,
  status text NOT NULL CHECK (status IN ('awaiting_approval', 'approved', 'rejected', 'rejected_paid_flagged')),
  required_approvals integer NOT NULL CHECK (required_approvals IN (1, 2)),
  version integer NOT NULL DEFAULT 1,
  created_by_user_id uuid NOT NULL REFERENCES app_user(id),
  ledger_entry_id uuid NULL REFERENCES ledger_entry(id),
  business_date date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS voucher_approval (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES institution(id),
  voucher_id uuid NOT NULL REFERENCES voucher(id),
  voucher_version integer NOT NULL,
  approver_user_id uuid NOT NULL REFERENCES app_user(id),
  decision text NOT NULL CHECK (decision IN ('approved', 'rejected')),
  reason text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (institution_id, voucher_id, voucher_version, approver_user_id)
);

CREATE TABLE IF NOT EXISTS fund_transfer (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES institution(id),
  from_fund_id uuid NOT NULL REFERENCES fund(id),
  to_fund_id uuid NOT NULL REFERENCES fund(id),
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  reason text NOT NULL,
  status text NOT NULL CHECK (status IN ('awaiting_approval', 'approved', 'rejected')),
  created_by_user_id uuid NOT NULL REFERENCES app_user(id),
  business_date date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS fund_transfer_approval (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES institution(id),
  transfer_id uuid NOT NULL REFERENCES fund_transfer(id),
  approver_user_id uuid NOT NULL REFERENCES app_user(id),
  decision text NOT NULL CHECK (decision IN ('approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (institution_id, transfer_id, approver_user_id)
);

ALTER TABLE cash_count ENABLE ROW LEVEL SECURITY;
ALTER TABLE cash_count FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cash_count_tenant_isolation ON cash_count;
CREATE POLICY cash_count_tenant_isolation ON cash_count
  USING (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid)
  WITH CHECK (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid);

ALTER TABLE voucher ENABLE ROW LEVEL SECURITY;
ALTER TABLE voucher FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS voucher_tenant_isolation ON voucher;
CREATE POLICY voucher_tenant_isolation ON voucher
  USING (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid)
  WITH CHECK (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid);

ALTER TABLE voucher_approval ENABLE ROW LEVEL SECURITY;
ALTER TABLE voucher_approval FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS voucher_approval_tenant_isolation ON voucher_approval;
CREATE POLICY voucher_approval_tenant_isolation ON voucher_approval
  USING (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid)
  WITH CHECK (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid);

ALTER TABLE fund_transfer ENABLE ROW LEVEL SECURITY;
ALTER TABLE fund_transfer FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fund_transfer_tenant_isolation ON fund_transfer;
CREATE POLICY fund_transfer_tenant_isolation ON fund_transfer
  USING (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid)
  WITH CHECK (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid);

ALTER TABLE fund_transfer_approval ENABLE ROW LEVEL SECURITY;
ALTER TABLE fund_transfer_approval FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fund_transfer_approval_tenant_isolation ON fund_transfer_approval;
CREATE POLICY fund_transfer_approval_tenant_isolation ON fund_transfer_approval
  USING (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid)
  WITH CHECK (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid);

GRANT SELECT, INSERT ON cash_count, voucher_approval, fund_transfer_approval TO hmsjd_api;
GRANT SELECT, INSERT, UPDATE ON voucher, fund_transfer TO hmsjd_api;
