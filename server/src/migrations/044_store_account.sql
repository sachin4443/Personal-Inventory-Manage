-- Partner store account: rename with history, reversible disable, deletion with a cancel window. Additive.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS store_status text NOT NULL DEFAULT 'active';
DO $$ BEGIN
  ALTER TABLE businesses ADD CONSTRAINT businesses_store_status_check CHECK (store_status IN ('active', 'disabled', 'deleting', 'deleted'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS shop_was_enabled boolean;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS delete_after timestamptz;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS exported_at timestamptz;

CREATE TABLE IF NOT EXISTS store_changes (
  id           bigserial PRIMARY KEY,
  business_id  bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id      bigint REFERENCES users(id) ON DELETE SET NULL,
  action       text NOT NULL CHECK (action IN ('rename', 'disable', 'reactivate', 'delete', 'cancel_delete', 'deleted')),
  old_name     text NOT NULL DEFAULT '',
  new_name     text NOT NULL DEFAULT '',
  reason       text NOT NULL DEFAULT '',
  consent_text text NOT NULL DEFAULT '',
  otp_ok_at    timestamptz,
  cancel_until timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS store_changes_biz ON store_changes (business_id, id DESC);

-- requests from the public web page (no sign-in): handled by the site admin, never acted on automatically
CREATE TABLE IF NOT EXISTS deletion_requests (
  id          bigserial PRIMARY KEY,
  email       text NOT NULL,
  store_name  text NOT NULL DEFAULT '',
  note        text NOT NULL DEFAULT '',
  status      text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'done', 'rejected')),
  handled_by  bigint REFERENCES users(id) ON DELETE SET NULL,
  handled_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
