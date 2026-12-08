-- Seetaram Hisab 2.1 — coin/note item fields, active flags, online shop orders, visitor analytics.

ALTER TABLE items ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;
ALTER TABLE items ADD COLUMN IF NOT EXISTS in_shop boolean NOT NULL DEFAULT true;
ALTER TABLE items ADD COLUMN IF NOT EXISTS region text NOT NULL DEFAULT '';
ALTER TABLE items ADD COLUMN IF NOT EXISTS country text NOT NULL DEFAULT '';
ALTER TABLE items ADD COLUMN IF NOT EXISTS denomination text NOT NULL DEFAULT '';
ALTER TABLE items ADD COLUMN IF NOT EXISTS year_series text NOT NULL DEFAULT '';
ALTER TABLE items ADD COLUMN IF NOT EXISTS governor text NOT NULL DEFAULT '';
ALTER TABLE items ADD COLUMN IF NOT EXISTS serial_no text NOT NULL DEFAULT '';
ALTER TABLE items ADD COLUMN IF NOT EXISTS fancy_type text NOT NULL DEFAULT '';
ALTER TABLE items ADD COLUMN IF NOT EXISTS grade text NOT NULL DEFAULT '';
ALTER TABLE items ADD COLUMN IF NOT EXISTS image_ref text NOT NULL DEFAULT '';

ALTER TABLE parties ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;
ALTER TABLE parties ADD COLUMN IF NOT EXISTS user_id bigint REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS parties_user_idx ON parties (business_id, user_id);

ALTER TABLE businesses ADD COLUMN IF NOT EXISTS shop_slug text;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS shop_enabled boolean NOT NULL DEFAULT true;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS shop_note text NOT NULL DEFAULT '';
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS upi_id text NOT NULL DEFAULT '';
UPDATE businesses SET shop_slug = substr(md5(random()::text || id::text), 1, 10) WHERE shop_slug IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS businesses_shop_slug_idx ON businesses (shop_slug);

ALTER TABLE users ADD COLUMN IF NOT EXISTS account_type text NOT NULL DEFAULT 'business';

-- Orders placed by customers from the online shop. Each order is also a sale bill (txn).
CREATE TABLE IF NOT EXISTS orders (
  id          bigserial PRIMARY KEY,
  business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  number      text NOT NULL,
  user_id     bigint REFERENCES users(id) ON DELETE SET NULL,
  party_id    bigint REFERENCES parties(id) ON DELETE SET NULL,
  txn_id      bigint REFERENCES txns(id) ON DELETE SET NULL,
  status      text NOT NULL DEFAULT 'new' CHECK (status IN ('new','confirmed','shipped','delivered','cancelled')),
  name        text NOT NULL DEFAULT '',
  phone       text NOT NULL DEFAULT '',
  email       text NOT NULL DEFAULT '',
  address     text NOT NULL DEFAULT '',
  note        text NOT NULL DEFAULT '',
  total       numeric(14,2) NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS orders_biz_idx ON orders (business_id, id DESC);
CREATE INDEX IF NOT EXISTS orders_user_idx ON orders (user_id, id DESC);

-- Website visits (no personal data: a random visitor id from a cookie).
CREATE TABLE IF NOT EXISTS page_views (
  id          bigserial PRIMARY KEY,
  day         date NOT NULL DEFAULT CURRENT_DATE,
  at          timestamptz NOT NULL DEFAULT now(),
  visitor     text NOT NULL,
  path        text NOT NULL DEFAULT '',
  kind        text NOT NULL DEFAULT 'page',
  business_id bigint REFERENCES businesses(id) ON DELETE CASCADE,
  item_id     bigint,
  user_id     bigint REFERENCES users(id) ON DELETE SET NULL,
  referrer    text NOT NULL DEFAULT '',
  device      text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS page_views_day_idx ON page_views (day);
CREATE INDEX IF NOT EXISTS page_views_biz_idx ON page_views (business_id, day);
