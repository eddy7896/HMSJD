-- P1-3a: Funds, opening balances, append-only ledger, and idempotency keys (ADR-0006, ADR-0007).
-- Forward-only migration.

CREATE TABLE IF NOT EXISTS fund (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES institution(id),
  code text NOT NULL CHECK (code IN ('general', 'property_income', 'capital', 'zakat', 'sadaqat', 'fitr', 'imdad')),
  restricted boolean NOT NULL,
  opening_balance_paise bigint NULL CHECK (opening_balance_paise IS NULL OR opening_balance_paise >= 0),
  opening_balance_set_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (institution_id, code)
);

CREATE TABLE IF NOT EXISTS ledger_entry (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES institution(id),
  fund_id uuid NOT NULL REFERENCES fund(id),
  entry_kind text NOT NULL CHECK (entry_kind IN ('chanda', 'cash_count', 'voucher', 'transfer_in', 'transfer_out', 'reversal')),
  amount_paise bigint NOT NULL CHECK (amount_paise <> 0),
  household_id uuid NULL REFERENCES household(id),
  beneficiary_name text NULL,
  reason text NULL,
  reverses_entry_id uuid NULL REFERENCES ledger_entry(id),
  client_event_id uuid NULL,
  business_date date NOT NULL,
  recorded_at_client timestamptz NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  receipt_number text NULL,
  created_by_user_id uuid NOT NULL REFERENCES app_user(id)
);

CREATE UNIQUE INDEX IF NOT EXISTS ledger_entry_reverse_once_idx
  ON ledger_entry (institution_id, reverses_entry_id)
  WHERE reverses_entry_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS ledger_entry_client_event_idx
  ON ledger_entry (institution_id, client_event_id)
  WHERE client_event_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ledger_entry_fund_idx
  ON ledger_entry (institution_id, fund_id, received_at DESC);

DROP TRIGGER IF EXISTS ledger_entry_append_only ON ledger_entry;
CREATE TRIGGER ledger_entry_append_only
BEFORE UPDATE OR DELETE ON ledger_entry
FOR EACH ROW
EXECUTE FUNCTION prevent_append_only_mutation();

CREATE TABLE IF NOT EXISTS idempotency_record (
  institution_id uuid NOT NULL REFERENCES institution(id),
  idempotency_key text NOT NULL,
  request_hash text NOT NULL,
  status_code integer NOT NULL,
  response_body jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (institution_id, idempotency_key)
);

ALTER TABLE fund ENABLE ROW LEVEL SECURITY;
ALTER TABLE fund FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fund_tenant_isolation ON fund;
CREATE POLICY fund_tenant_isolation ON fund
  USING (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid)
  WITH CHECK (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid);

ALTER TABLE ledger_entry ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_entry FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ledger_entry_tenant_isolation ON ledger_entry;
CREATE POLICY ledger_entry_tenant_isolation ON ledger_entry
  USING (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid)
  WITH CHECK (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid);

ALTER TABLE idempotency_record ENABLE ROW LEVEL SECURITY;
ALTER TABLE idempotency_record FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS idempotency_record_tenant_isolation ON idempotency_record;
CREATE POLICY idempotency_record_tenant_isolation ON idempotency_record
  USING (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid)
  WITH CHECK (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON fund TO hmsjd_api;
GRANT SELECT, INSERT ON ledger_entry TO hmsjd_api;
REVOKE UPDATE, DELETE ON ledger_entry FROM hmsjd_api;
GRANT SELECT, INSERT ON idempotency_record TO hmsjd_api;
