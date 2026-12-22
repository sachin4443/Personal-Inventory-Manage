-- Market price check: what the same item sells for on other portals (found by an AI with web search); nothing changes by itself
CREATE TABLE IF NOT EXISTS price_checks (
  business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  item_id bigint NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  found boolean NOT NULL DEFAULT false,
  low numeric(14,2), high numeric(14,2), typical numeric(14,2),
  confidence text NOT NULL DEFAULT 'low',
  matches jsonb NOT NULL DEFAULT '[]'::jsonb,
  note text NOT NULL DEFAULT '',
  by text NOT NULL DEFAULT '',
  our_price numeric(14,2),
  checked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, item_id)
);
