-- Sign-in and registration design (2026-12-15): a president can cancel a pending invite. Forward-only:
-- widen the status check on member_invite. A cancelled invite is never claimed (claims read `pending` only).

ALTER TABLE member_invite DROP CONSTRAINT IF EXISTS member_invite_status_check;
ALTER TABLE member_invite
  ADD CONSTRAINT member_invite_status_check CHECK (status IN ('pending', 'accepted', 'revoked', 'cancelled'));
