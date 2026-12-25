-- Collector features: catalogue references and trust fields on products, saved searches / follows / wantlist with alerts,
-- "My Collection", make-an-offer, product questions, weekly digest opt-in. Additive only (no data changed or removed).

ALTER TABLE items ADD COLUMN IF NOT EXISTS catalog_ref text NOT NULL DEFAULT '';        -- e.g. "Pick 12a · KM 512 · SPMC 34"
ALTER TABLE items ADD COLUMN IF NOT EXISTS condition_note text NOT NULL DEFAULT '';     -- honest words on the condition (pinholes, folds…)
ALTER TABLE items ADD COLUMN IF NOT EXISTS genuine boolean NOT NULL DEFAULT false;      -- the seller guarantees the piece is genuine
ALTER TABLE items ADD COLUMN IF NOT EXISTS provenance text NOT NULL DEFAULT '';         -- public provenance note (acquired_from stays private)
ALTER TABLE items ADD COLUMN IF NOT EXISTS one_of_a_kind boolean NOT NULL DEFAULT false; -- the seller states it is unique (honest scarcity)
ALTER TABLE items ADD COLUMN IF NOT EXISTS offers_ok boolean NOT NULL DEFAULT false;    -- buyers may make an offer
ALTER TABLE items ADD COLUMN IF NOT EXISTS listed_at timestamptz;                       -- first time it was put in the shop (early access, fresh finds)
UPDATE items SET listed_at = created_at WHERE listed_at IS NULL AND in_shop;

-- saved searches ("search"), followed categories / series ("follow"), wantlist entries ("want"), "notify me when similar is listed" ("similar")
CREATE TABLE IF NOT EXISTS collector_watches (
  id          bigserial PRIMARY KEY,
  user_id     bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('search', 'follow', 'want', 'similar')),
  label       text NOT NULL DEFAULT '',
  query       jsonb NOT NULL DEFAULT '{}',
  alert       boolean NOT NULL DEFAULT true,
  last_check  timestamptz NOT NULL DEFAULT now(),
  last_hit    timestamptz,
  hits        int NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS collector_watches_user ON collector_watches (user_id, kind);
CREATE UNIQUE INDEX IF NOT EXISTS collector_watches_once ON collector_watches (user_id, kind, md5(query::text));

-- pieces a watch has already found (no alert twice; a later price drop is told once more)
CREATE TABLE IF NOT EXISTS watch_hits (
  watch_id    bigint NOT NULL REFERENCES collector_watches(id) ON DELETE CASCADE,
  item_id     bigint NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  seen_price  numeric(14,2),
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (watch_id, item_id)
);

-- My Collection: pieces a collector owns or wants (from their delivered orders, or added by hand). Private unless shared.
CREATE TABLE IF NOT EXISTS my_collection (
  id           bigserial PRIMARY KEY,
  user_id      bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status       text NOT NULL DEFAULT 'owned' CHECK (status IN ('owned', 'wanted')),
  source       text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'purchase')),
  item_id      bigint REFERENCES items(id) ON DELETE SET NULL,
  order_id     bigint REFERENCES orders(id) ON DELETE SET NULL,
  shop         text NOT NULL DEFAULT '',
  photo_id     bigint,
  name         text NOT NULL,
  item_type    text NOT NULL DEFAULT '',
  country      text NOT NULL DEFAULT '',
  denomination text NOT NULL DEFAULT '',
  year_series  text NOT NULL DEFAULT '',
  governor     text NOT NULL DEFAULT '',
  ruler        text NOT NULL DEFAULT '',
  catalog_ref  text NOT NULL DEFAULT '',
  grade        text NOT NULL DEFAULT '',
  paid         numeric(14,2),
  est_value    numeric(14,2),
  note         text NOT NULL DEFAULT '',
  acquired_on  date,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS my_collection_user ON my_collection (user_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS my_collection_purchase ON my_collection (user_id, order_id, item_id) WHERE source = 'purchase';

ALTER TABLE users ADD COLUMN IF NOT EXISTS showcase_token text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS digest_optin boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS digest_optin_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS digest_sent_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS users_showcase_token ON users (showcase_token) WHERE showcase_token IS NOT NULL;

-- "Make an offer": the buyer offers a price for one piece; the seller accepts, counters or declines; an accepted price is used at checkout
CREATE TABLE IF NOT EXISTS item_offers (
  id           bigserial PRIMARY KEY,
  business_id  bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  item_id      bigint NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  user_id      bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount       numeric(14,2) NOT NULL,
  list_price   numeric(14,2) NOT NULL,
  message      text NOT NULL DEFAULT '',
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'countered', 'declined', 'withdrawn', 'expired', 'used')),
  counter      numeric(14,2),
  reply        text NOT NULL DEFAULT '',
  order_id     bigint REFERENCES orders(id) ON DELETE SET NULL,
  expires_at   timestamptz,
  decided_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS item_offers_biz ON item_offers (business_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS item_offers_user ON item_offers (user_id, created_at DESC);

-- questions about a product, answered by the seller; shown once answered (and not hidden)
CREATE TABLE IF NOT EXISTS product_questions (
  id           bigserial PRIMARY KEY,
  business_id  bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  item_id      bigint NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  user_id      bigint REFERENCES users(id) ON DELETE SET NULL,
  question     text NOT NULL,
  answer       text NOT NULL DEFAULT '',
  answered_by  bigint REFERENCES users(id) ON DELETE SET NULL,
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'published', 'hidden')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  answered_at  timestamptz
);
CREATE INDEX IF NOT EXISTS product_questions_item ON product_questions (item_id, status);
CREATE INDEX IF NOT EXISTS product_questions_biz ON product_questions (business_id, status, created_at DESC);

-- the first time a product goes into the shop, by any path (form, bulk edit, import)
CREATE OR REPLACE FUNCTION items_listed_at() RETURNS trigger AS $$
BEGIN
  IF NEW.in_shop AND NEW.listed_at IS NULL THEN NEW.listed_at := now(); END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS items_listed_at ON items;
CREATE TRIGGER items_listed_at BEFORE INSERT OR UPDATE OF in_shop ON items FOR EACH ROW EXECUTE FUNCTION items_listed_at();
