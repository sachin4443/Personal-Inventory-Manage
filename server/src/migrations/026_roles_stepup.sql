-- Phase 1 step 2: four more roles in a business, and the "confirm it's you" time on a session.
ALTER TABLE memberships DROP CONSTRAINT IF EXISTS memberships_role_check;
ALTER TABLE memberships ADD CONSTRAINT memberships_role_check CHECK (role IN ('owner','manager','staff','viewer','scanner','editor','sales','accountant'));
ALTER TABLE invites DROP CONSTRAINT IF EXISTS invites_role_check;
ALTER TABLE invites ADD CONSTRAINT invites_role_check CHECK (role IN ('manager','staff','viewer','scanner','editor','sales','accountant'));
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS stepped_up_at timestamptz;
