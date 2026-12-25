-- Customer profile & partner retention. Additive only: new tables and columns, nothing dropped or rewritten.

-- recently viewed products: kept against the signed-in account (members only), newest first, 40 per person
CREATE TABLE IF NOT EXISTS recent_views (
  user_id     bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  item_id     bigint NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  viewed_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, item_id)
);
CREATE INDEX IF NOT EXISTS recent_views_user ON recent_views (user_id, viewed_at DESC);

-- address book: several saved addresses per customer; the default one fills the checkout
CREATE TABLE IF NOT EXISTS user_addresses (
  id          bigserial PRIMARY KEY,
  user_id     bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label       text NOT NULL DEFAULT '',
  name        text NOT NULL DEFAULT '',
  phone       text NOT NULL DEFAULT '',
  address     text NOT NULL,
  is_default  boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS user_addresses_user ON user_addresses (user_id, is_default DESC, id);
-- today's one saved address becomes the first entry of the book (once)
INSERT INTO user_addresses (user_id, label, name, phone, address, is_default)
  SELECT u.id, 'Home', u.name, u.phone, u.address, true FROM users u
  WHERE COALESCE(u.address, '') <> '' AND NOT EXISTS (SELECT 1 FROM user_addresses a WHERE a.user_id = u.id);

-- account deletion by the customer: the account is anonymised and closed (status 'disabled'), never re-opened
ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

-- partner plan reminders already sent (7, 3, 1 days before the end, on the end day, end of grace), so each goes once
CREATE TABLE IF NOT EXISTS plan_alerts (
  subscription_id bigint NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
  kind            text NOT NULL,
  sent_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (subscription_id, kind)
);
