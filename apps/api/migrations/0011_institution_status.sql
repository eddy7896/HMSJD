-- Sign-in and registration design (2026-12-15): a registered mosque starts `pending` until the owner
-- verifies it. Forward-only. Existing mosques stay `verified` through the column default.

ALTER TABLE institution
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'verified'
    CHECK (status IN ('pending', 'verified', 'rejected')),
  ADD COLUMN IF NOT EXISTS status_reason text NULL,
  ADD COLUMN IF NOT EXISTS town text NULL,
  ADD COLUMN IF NOT EXISTS registered_by_user_id uuid NULL REFERENCES app_user(id);

-- The API changes only the status and its reason (verify or reject); nothing else about a mosque.
GRANT UPDATE (status, status_reason) ON institution TO hmsjd_api;
