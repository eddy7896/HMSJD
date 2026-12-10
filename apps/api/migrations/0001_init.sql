-- P0-9: Base tenancy, identity, and append-only audit schema (ADR-0001, ADR-0006).
-- Forward-only migration.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hmsjd_api') THEN
    CREATE ROLE hmsjd_api NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hmsjd_public') THEN
    CREATE ROLE hmsjd_public NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS institution (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  admin_unit_id uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS app_user (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid text NOT NULL UNIQUE,
  phone_e164 text NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS membership (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES institution(id),
  app_user_id uuid NOT NULL REFERENCES app_user(id),
  role text NOT NULL CHECK (role IN ('treasurer', 'president', 'committee')),
  can_approve_vouchers boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (institution_id, app_user_id)
);

CREATE TABLE IF NOT EXISTS audit_event (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES institution(id),
  actor_user_id uuid NOT NULL REFERENCES app_user(id),
  on_behalf_of_user_id uuid NULL REFERENCES app_user(id),
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION prevent_append_only_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Rows in % are append-only and cannot be modified or deleted', TG_TABLE_NAME;
END;
$$;

DROP TRIGGER IF EXISTS audit_event_append_only ON audit_event;
CREATE TRIGGER audit_event_append_only
BEFORE UPDATE OR DELETE ON audit_event
FOR EACH ROW
EXECUTE FUNCTION prevent_append_only_mutation();

-- Force Row-Level Security on all tenant-owned tables (ADR-0001).
ALTER TABLE membership ENABLE ROW LEVEL SECURITY;
ALTER TABLE membership FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS membership_tenant_isolation ON membership;
CREATE POLICY membership_tenant_isolation ON membership
  USING (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid)
  WITH CHECK (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid);

ALTER TABLE audit_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_event FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS audit_event_tenant_isolation ON audit_event;
CREATE POLICY audit_event_tenant_isolation ON audit_event
  USING (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid)
  WITH CHECK (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON membership TO hmsjd_api;
GRANT SELECT, INSERT ON audit_event TO hmsjd_api;
REVOKE UPDATE, DELETE ON audit_event FROM hmsjd_api;
GRANT SELECT ON institution, app_user TO hmsjd_api;
