-- P1-1: Member invites for phone-based onboarding (ADR-0002, ADR-0003).
-- Forward-only migration.

CREATE TABLE IF NOT EXISTS member_invite (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES institution(id),
  phone_e164 text NOT NULL,
  role text NOT NULL CHECK (role IN ('treasurer', 'president', 'committee')),
  can_approve_vouchers boolean NOT NULL DEFAULT false,
  invited_by_user_id uuid NULL REFERENCES app_user(id),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked')),
  accepted_by_user_id uuid NULL REFERENCES app_user(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS member_invite_pending_unique
  ON member_invite (institution_id, phone_e164)
  WHERE status = 'pending';

ALTER TABLE member_invite ENABLE ROW LEVEL SECURITY;
ALTER TABLE member_invite FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS member_invite_tenant_isolation ON member_invite;
CREATE POLICY member_invite_tenant_isolation ON member_invite
  USING (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid)
  WITH CHECK (institution_id = NULLIF(current_setting('app.institution_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON member_invite TO hmsjd_api;
