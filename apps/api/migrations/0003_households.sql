-- P1-2a: Households table with forced RLS and versioned deactivation (ADR-0001, ADR-0006, SSOT H-1..H-3).
-- Forward-only migration.

CREATE TABLE IF NOT EXISTS household (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES institution(id),
  head_name text NOT NULL,
  lane text NOT NULL,
  house_or_landmark text NOT NULL,
  phone_e164 text NULL,
  pledge_paise bigint NULL CHECK (pledge_paise IS NULL OR pledge_paise >= 0),
  welfare_flag boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS household_institution_lane_idx
  ON household (institution_id, lane, active);

ALTER TABLE household ENABLE ROW LEVEL SECURITY;
ALTER TABLE household FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS household_tenant_isolation ON household;
CREATE POLICY household_tenant_isolation ON household
  USING (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid)
  WITH CHECK (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON household TO hmsjd_api;
