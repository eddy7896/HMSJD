-- P3-1: Frozen monthly report snapshots and revisions (ADR-0001, ADR-0007).
-- Forward-only migration.

CREATE TABLE IF NOT EXISTS published_report (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES institution(id),
  year_month text NOT NULL CHECK (year_month ~ '^\d{4}-\d{2}$'),
  revision integer NOT NULL CHECK (revision >= 1),
  totals jsonb NOT NULL,
  published_by_user_id uuid NOT NULL REFERENCES app_user(id),
  published_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (institution_id, year_month, revision)
);

DROP TRIGGER IF EXISTS published_report_append_only ON published_report;
CREATE TRIGGER published_report_append_only
BEFORE UPDATE OR DELETE ON published_report
FOR EACH ROW
EXECUTE FUNCTION prevent_append_only_mutation();

ALTER TABLE published_report ENABLE ROW LEVEL SECURITY;
ALTER TABLE published_report FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS published_report_tenant_isolation ON published_report;
CREATE POLICY published_report_tenant_isolation ON published_report
  USING (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid)
  WITH CHECK (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid);

GRANT SELECT, INSERT ON published_report TO hmsjd_api;
REVOKE UPDATE, DELETE ON published_report FROM hmsjd_api;
GRANT SELECT ON published_report TO hmsjd_public;
