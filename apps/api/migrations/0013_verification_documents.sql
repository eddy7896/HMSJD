-- Sign-in and registration design (2026-12-15): documents a masjid sends so the owner can verify it.
-- They are personal data: the bytes live in the private blob store (never in this table) and every row is
-- secured by mosque, like bill photos. Forward-only.

CREATE TABLE IF NOT EXISTS verification_document (
  id text PRIMARY KEY CHECK (id ~ '^[0-9a-f]{32}$'),
  institution_id uuid NOT NULL REFERENCES institution(id),
  kind text NOT NULL CHECK (kind IN ('registration_certificate', 'president_id', 'other')),
  blob_key text NOT NULL,
  content_type text NOT NULL,
  byte_size integer NOT NULL CHECK (byte_size > 0),
  uploaded_by_user_id uuid NOT NULL REFERENCES app_user(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE verification_document ENABLE ROW LEVEL SECURITY;
ALTER TABLE verification_document FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS verification_document_tenant_isolation ON verification_document;
CREATE POLICY verification_document_tenant_isolation ON verification_document
  USING (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid)
  WITH CHECK (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid);
GRANT SELECT, INSERT ON verification_document TO hmsjd_api;

-- One row per mosque: when it last sent its documents for review.
CREATE TABLE IF NOT EXISTS verification_submission (
  institution_id uuid PRIMARY KEY REFERENCES institution(id),
  submitted_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE verification_submission ENABLE ROW LEVEL SECURITY;
ALTER TABLE verification_submission FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS verification_submission_tenant_isolation ON verification_submission;
CREATE POLICY verification_submission_tenant_isolation ON verification_submission
  USING (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid)
  WITH CHECK (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE ON verification_submission TO hmsjd_api;
