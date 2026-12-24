-- Phase 2 step 5: stock-takes. A stock-take takes a snapshot of what should be in a place (or everywhere), records
-- every scan (who, when), and at Finish lists what does not match. Nothing changes in the stock until an owner or a
-- manager resolves a line. Additive: new tables only.
CREATE TABLE IF NOT EXISTS stocktakes (
  id           bigserial PRIMARY KEY,
  business_id  bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  number       int NOT NULL,
  place_id     bigint REFERENCES places(id) ON DELETE SET NULL,   -- NULL = everything
  place_path   text NOT NULL DEFAULT '',                          -- as it was named at the start
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'finished', 'closed', 'cancelled')),
  note         text NOT NULL DEFAULT '',
  started_by   bigint REFERENCES users(id) ON DELETE SET NULL,
  started_at   timestamptz NOT NULL DEFAULT now(),
  finished_by  bigint REFERENCES users(id) ON DELETE SET NULL,
  finished_at  timestamptz,
  closed_at    timestamptz,
  UNIQUE (business_id, number)
);
-- only one open stock-take per place (or one for everything) at a time
CREATE UNIQUE INDEX IF NOT EXISTS stocktakes_one_open ON stocktakes (business_id, COALESCE(place_id, 0)) WHERE status = 'open';

-- what should be there when it started
CREATE TABLE IF NOT EXISTS stocktake_expected (
  stocktake_id  bigint NOT NULL REFERENCES stocktakes(id) ON DELETE CASCADE,
  item_id       bigint NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  qty           numeric(14,3) NOT NULL,
  quantity_item boolean NOT NULL DEFAULT false,
  place_id      bigint,
  PRIMARY KEY (stocktake_id, item_id)
);

-- every scan or count, as it happened
CREATE TABLE IF NOT EXISTS stocktake_scans (
  id            bigserial PRIMARY KEY,
  stocktake_id  bigint NOT NULL REFERENCES stocktakes(id) ON DELETE CASCADE,
  raw           text NOT NULL,                 -- what was scanned or typed
  item_id       bigint REFERENCES items(id) ON DELETE SET NULL,
  counted       numeric(14,3),                 -- a quantity item: the number counted (the latest count wins)
  result        text NOT NULL CHECK (result IN ('ok', 'again', 'unexpected', 'sold', 'unknown', 'count')),
  client_key    text,                          -- the phone's own id for a scan, so a resent scan is kept once
  user_id       bigint REFERENCES users(id) ON DELETE SET NULL,
  scanned_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stocktake_scans_st ON stocktake_scans (stocktake_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS stocktake_scans_key ON stocktake_scans (stocktake_id, client_key) WHERE client_key IS NOT NULL;

-- the mismatch report (made at Finish) and how each line was resolved
CREATE TABLE IF NOT EXISTS stocktake_lines (
  id            bigserial PRIMARY KEY,
  stocktake_id  bigint NOT NULL REFERENCES stocktakes(id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('missing', 'count', 'unexpected', 'sold', 'unknown')),
  item_id       bigint REFERENCES items(id) ON DELETE SET NULL,
  raw           text NOT NULL DEFAULT '',
  expected      numeric(14,3),
  found         numeric(14,3),
  item_place    text NOT NULL DEFAULT '',     -- where the record says it is (for an unexpected piece)
  resolution    text CHECK (resolution IN ('moved', 'missing', 'corrected', 'found', 'note')),
  resolution_note text NOT NULL DEFAULT '',
  resolved_by   bigint REFERENCES users(id) ON DELETE SET NULL,
  resolved_at   timestamptz
);
CREATE INDEX IF NOT EXISTS stocktake_lines_st ON stocktake_lines (stocktake_id, id);
