-- Smart offers: limits the server enforces, and offer proposals that the owner approves. Additive.
-- Limits are off (NULL) until the owner sets them, so no live price changes when this is installed.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS offer_max_discount numeric(5,2);
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS offer_min_margin numeric(5,2);
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS offer_recheck_days int NOT NULL DEFAULT 30;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS offer_recheck_on date;
ALTER TABLE items ADD COLUMN IF NOT EXISTS offer_id bigint;

CREATE TABLE IF NOT EXISTS offer_proposals (
  id            bigserial PRIMARY KEY,
  business_id   bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  item_id       bigint NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  pct           numeric(5,2) NOT NULL CHECK (pct > 0 AND pct <= 90),
  price_before  numeric(14,2) NOT NULL,
  price_after   numeric(14,2) NOT NULL,
  source        text NOT NULL CHECK (source IN ('market', 'ageing', 'manual')),
  reason        text NOT NULL,
  source_detail jsonb NOT NULL DEFAULT '{}',   -- market: low/high/typical, by, checked_at, matches (where it was seen)
  source_date   timestamptz,                  -- when the price source was checked
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'ended', 'review')),
  review_reason text NOT NULL DEFAULT '',
  until         date,
  created_by    bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  decided_by    bigint REFERENCES users(id) ON DELETE SET NULL,
  decided_at    timestamptz,
  decide_note   text NOT NULL DEFAULT '',
  ended_at      timestamptz,
  rechecked_at  timestamptz
);
CREATE INDEX IF NOT EXISTS offer_proposals_biz ON offer_proposals (business_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS offer_proposals_one_open ON offer_proposals (item_id) WHERE status IN ('pending', 'approved', 'review');
