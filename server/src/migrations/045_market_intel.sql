-- Market intelligence and branch transfers. Additive; the places CHECK is only widened.
CREATE TABLE IF NOT EXISTS market_prices (
  id           bigserial PRIMARY KEY,
  business_id  bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  item_id      bigint NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('estimate', 'confirmed_sale')),
  low          numeric(14,2),
  high         numeric(14,2),
  amount       numeric(14,2),                -- typical estimate, or the price actually paid
  source       text NOT NULL,                -- e.g. "AI price check (low confidence)", "Auction: …"; never empty
  source_url   text NOT NULL DEFAULT '',
  observed_on  date NOT NULL DEFAULT CURRENT_DATE,
  note         text NOT NULL DEFAULT '',
  created_by   bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS market_prices_item ON market_prices (business_id, item_id, observed_on DESC);

ALTER TABLE items ADD COLUMN IF NOT EXISTS rarity text NOT NULL DEFAULT '';
ALTER TABLE items ADD COLUMN IF NOT EXISTS demand text NOT NULL DEFAULT '';
DO $$ BEGIN
  ALTER TABLE items ADD CONSTRAINT items_rarity_check CHECK (rarity IN ('', 'common', 'scarce', 'rare', 'very_rare'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE items ADD CONSTRAINT items_demand_check CHECK (demand IN ('', 'low', 'medium', 'high'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- a branch is a place too
ALTER TABLE places DROP CONSTRAINT IF EXISTS places_kind_check;
ALTER TABLE places ADD CONSTRAINT places_kind_check CHECK (kind IN ('branch', 'vault', 'shelf', 'box', 'album', 'page', 'drawer', 'consignment', 'other'));

CREATE TABLE IF NOT EXISTS transfers (
  id           bigserial PRIMARY KEY,
  business_id  bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  number       text NOT NULL,
  from_place   bigint REFERENCES places(id) ON DELETE SET NULL,
  to_place     bigint NOT NULL REFERENCES places(id),
  status       text NOT NULL DEFAULT 'in_transit' CHECK (status IN ('in_transit', 'received', 'cancelled')),
  note         text NOT NULL DEFAULT '',
  sent_by      bigint REFERENCES users(id) ON DELETE SET NULL,
  sent_at      timestamptz NOT NULL DEFAULT now(),
  received_by  bigint REFERENCES users(id) ON DELETE SET NULL,
  received_at  timestamptz,
  missing      jsonb NOT NULL DEFAULT '[]'   -- item ids not found on arrival
);
CREATE TABLE IF NOT EXISTS transfer_lines (
  transfer_id  bigint NOT NULL REFERENCES transfers(id) ON DELETE CASCADE,
  item_id      bigint NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  from_place   bigint REFERENCES places(id) ON DELETE SET NULL,
  PRIMARY KEY (transfer_id, item_id)
);
