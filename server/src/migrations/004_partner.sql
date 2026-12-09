-- Seetaram Hisab 2.3 — partner (business) sign-ups wait for the main admin's approval; customers keep their address.

ALTER TABLE users ADD COLUMN IF NOT EXISTS address text NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS partner_requests (
  id            bigserial PRIMARY KEY,
  user_id       bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  business_name text NOT NULL,
  phone         text NOT NULL DEFAULT '',
  city          text NOT NULL DEFAULT '',
  note          text NOT NULL DEFAULT '',
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reason        text NOT NULL DEFAULT '',
  business_id   bigint REFERENCES businesses(id) ON DELETE SET NULL,
  decided_by    bigint REFERENCES users(id) ON DELETE SET NULL,
  decided_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS partner_requests_user_idx ON partner_requests (user_id, id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS partner_requests_one_pending ON partner_requests (user_id) WHERE status = 'pending';
