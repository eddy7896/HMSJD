-- P5-1: What the PostgreSQL-backed stores need beyond migrations 0001 to 0006 (ADR-0001, ADR-0006).
-- Forward-only migration.

-- The API creates mosques and signs users in, so it needs to write these two untenanted tables.
GRANT INSERT ON institution TO hmsjd_api;
GRANT INSERT, UPDATE (phone_e164) ON app_user TO hmsjd_api;

-- A signed-in person may read their OWN memberships across mosques (to list "my mosques").
-- The caller's verified Firebase uid is set per transaction as app.firebase_uid.
DROP POLICY IF EXISTS membership_self_read ON membership;
CREATE POLICY membership_self_read ON membership
  FOR SELECT
  USING (
    app_user_id IN (
      SELECT id FROM app_user WHERE firebase_uid = NULLIF(current_setting('app.firebase_uid', true), '')
    )
  );

-- A signed-in person may read and accept invites sent to THEIR verified phone number,
-- before they belong to any mosque. The phone is set per transaction as app.phone_e164.
DROP POLICY IF EXISTS member_invite_phone_access ON member_invite;
CREATE POLICY member_invite_phone_access ON member_invite
  FOR ALL
  USING (phone_e164 = NULLIF(current_setting('app.phone_e164', true), ''))
  WITH CHECK (phone_e164 = NULLIF(current_setting('app.phone_e164', true), ''));

-- Bill photo metadata (the photo bytes live in the blob store, never in this table).
CREATE TABLE IF NOT EXISTS bill_photo (
  ref text PRIMARY KEY CHECK (ref ~ '^[0-9a-f]{32}$'),
  institution_id uuid NOT NULL REFERENCES institution(id),
  content_type text NOT NULL,
  size_bytes integer NOT NULL CHECK (size_bytes > 0),
  sha256 text NOT NULL,
  created_by_user_id uuid NOT NULL REFERENCES app_user(id),
  idempotency_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (institution_id, idempotency_key)
);

ALTER TABLE bill_photo ENABLE ROW LEVEL SECURITY;
ALTER TABLE bill_photo FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS bill_photo_tenant_isolation ON bill_photo;
CREATE POLICY bill_photo_tenant_isolation ON bill_photo
  USING (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid)
  WITH CHECK (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid);
GRANT SELECT, INSERT ON bill_photo TO hmsjd_api;

-- Receipt numbers: one counter per mosque per month, taken atomically.
CREATE TABLE IF NOT EXISTS receipt_counter (
  institution_id uuid NOT NULL REFERENCES institution(id),
  year_month text NOT NULL CHECK (year_month ~ '^\d{6}$'),
  last_number integer NOT NULL CHECK (last_number >= 1),
  PRIMARY KEY (institution_id, year_month)
);

ALTER TABLE receipt_counter ENABLE ROW LEVEL SECURITY;
ALTER TABLE receipt_counter FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS receipt_counter_tenant_isolation ON receipt_counter;
CREATE POLICY receipt_counter_tenant_isolation ON receipt_counter
  USING (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid)
  WITH CHECK (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE ON receipt_counter TO hmsjd_api;
