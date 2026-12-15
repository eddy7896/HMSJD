-- F-4 and F-10: a reversal of a cash count, approved voucher or transfer, and every opening balance,
-- are proposed by the treasurer and applied only when the president approves (SSOT F-4, F-10; ADR-0007).
-- Forward-only migration. Requests are not ledger rows: the ledger stays append-only.

CREATE TABLE IF NOT EXISTS correction_request (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES institution(id),
  kind text NOT NULL CHECK (kind IN ('reversal', 'opening_balance')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  fund_id uuid NULL REFERENCES fund(id),
  amount_paise bigint NULL CHECK (amount_paise IS NULL OR amount_paise >= 0),
  target_entry_id uuid NULL REFERENCES ledger_entry(id),
  reason text NULL,
  business_date date NULL,
  requested_by_user_id uuid NOT NULL REFERENCES app_user(id),
  decided_by_user_id uuid NULL REFERENCES app_user(id),
  decided_at timestamptz NULL,
  decision_reason text NULL,
  result_entry_id uuid NULL REFERENCES ledger_entry(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (kind = 'opening_balance' AND fund_id IS NOT NULL AND amount_paise IS NOT NULL AND target_entry_id IS NULL)
    OR (kind = 'reversal' AND target_entry_id IS NOT NULL AND reason IS NOT NULL AND business_date IS NOT NULL)
  ),
  CHECK (status = 'pending' OR (decided_by_user_id IS NOT NULL AND decided_at IS NOT NULL))
);

-- At most one open request per fund (opening balance) and per entry (reversal).
CREATE UNIQUE INDEX IF NOT EXISTS correction_request_open_fund
  ON correction_request (institution_id, fund_id) WHERE kind = 'opening_balance' AND status = 'pending';
CREATE UNIQUE INDEX IF NOT EXISTS correction_request_open_entry
  ON correction_request (institution_id, target_entry_id) WHERE kind = 'reversal' AND status = 'pending';
CREATE INDEX IF NOT EXISTS correction_request_list
  ON correction_request (institution_id, status, created_at DESC);

ALTER TABLE correction_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE correction_request FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS correction_request_tenant_isolation ON correction_request;
CREATE POLICY correction_request_tenant_isolation ON correction_request
  USING (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid)
  WITH CHECK (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON correction_request TO hmsjd_api;
REVOKE DELETE ON correction_request FROM hmsjd_api;
