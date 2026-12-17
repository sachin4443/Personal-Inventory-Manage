-- "Keep me signed in": sessions without it end when the browser / app is closed (session cookie)
-- and after a time without use. Existing sessions keep working as before.
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS remember boolean NOT NULL DEFAULT true;
