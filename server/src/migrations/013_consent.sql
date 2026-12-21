-- Partner consent letter: the text the new partner agreed to, and when.
ALTER TABLE partner_requests ADD COLUMN IF NOT EXISTS consent_text text NOT NULL DEFAULT '';
ALTER TABLE partner_requests ADD COLUMN IF NOT EXISTS consent_at timestamptz;
