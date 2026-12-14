-- P1-3c, P2-1, P2-2: per-mosque settings (voucher approval threshold, Hijri day adjustment) and witness signatures
-- on cash counts (SSOT V-4, L-2, C-2; ADR-0007). Forward-only migration.

CREATE TABLE IF NOT EXISTS institution_setting (
  institution_id uuid PRIMARY KEY REFERENCES institution(id),
  hijri_adjust_days smallint NOT NULL DEFAULT 0 CHECK (hijri_adjust_days BETWEEN -1 AND 1),
  voucher_threshold_paise bigint NOT NULL DEFAULT 500000 CHECK (voucher_threshold_paise > 0),
  updated_by_user_id uuid NULL REFERENCES app_user(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE institution_setting ENABLE ROW LEVEL SECURITY;
ALTER TABLE institution_setting FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS institution_setting_tenant_isolation ON institution_setting;
CREATE POLICY institution_setting_tenant_isolation ON institution_setting
  USING (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid)
  WITH CHECK (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE ON institution_setting TO hmsjd_api;

-- A witness without an account signs on screen; the strokes are kept small, as JSON.
ALTER TABLE cash_count ADD COLUMN IF NOT EXISTS witness_signatures jsonb NULL;
