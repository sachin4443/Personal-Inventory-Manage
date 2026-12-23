-- AI features only for the users the admin turns them on for (the site admin always has them)
ALTER TABLE users ADD COLUMN IF NOT EXISTS ai_enabled boolean NOT NULL DEFAULT false;
