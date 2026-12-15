-- ADR-0003 amendment (2026-12-15): the vice president role. Forward-only: widen the role check on
-- membership and member_invite. The limit of two vice presidents per mosque is enforced in the API.

ALTER TABLE membership DROP CONSTRAINT IF EXISTS membership_role_check;
ALTER TABLE membership
  ADD CONSTRAINT membership_role_check CHECK (role IN ('treasurer', 'president', 'vice_president', 'committee'));

ALTER TABLE member_invite DROP CONSTRAINT IF EXISTS member_invite_role_check;
ALTER TABLE member_invite
  ADD CONSTRAINT member_invite_role_check CHECK (role IN ('treasurer', 'president', 'vice_president', 'committee'));
