-- Security round (additive only): device-bound PIN, progressive PIN lockout, second step for admins and sellers,
-- email verification for quick sign-ups.

-- a browser or phone where the account signed in with a strong method (passkey, fingerprint, email code); a PIN works only here
CREATE TABLE IF NOT EXISTS trusted_devices (
  id           bigserial PRIMARY KEY,
  user_id      bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   text NOT NULL UNIQUE,
  name         text NOT NULL DEFAULT '',
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS trusted_devices_user_idx ON trusted_devices (user_id);

-- each lockout doubles the next one (15 min, 30 min, 1 h … up to 24 h); a correct PIN resets it
ALTER TABLE users ADD COLUMN IF NOT EXISTS pin_lock_level int NOT NULL DEFAULT 0;

-- accounts made with an email code are verified; quick shop sign-ups without a code (before this round) are not
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;
UPDATE users u SET email_verified_at = u.created_at
  WHERE u.email_verified_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM activity_log a WHERE a.user_id = u.id AND a.action = 'auth.register' AND a.detail LIKE 'shop customer, no email code%');

-- an admin or seller who signed in with only an email code still has to pass the second step (passkey, fingerprint or PIN)
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS mfa_pending boolean NOT NULL DEFAULT false;
