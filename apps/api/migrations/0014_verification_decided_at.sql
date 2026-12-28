-- Sign-in and registration design (2026-12-15): when the owner last decided on a masjid's documents.
-- A masjid waits in the owner's queue while it has a submission newer than the last decision, so a
-- masjid that was rejected and sends its documents again is listed again. Forward-only.

ALTER TABLE verification_submission ADD COLUMN IF NOT EXISTS decided_at timestamptz NULL;
-- hmsjd_api already holds SELECT, INSERT, UPDATE on verification_submission (0013); row-level security
-- by app.institution_id still applies to every read and write, the owner's included.
