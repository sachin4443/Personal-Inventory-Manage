-- Phase 2 step 1: places (vault › album › page …) and inventory fields on products. Additive only; the old free-text
-- location stays as it is.
CREATE TABLE IF NOT EXISTS places (
  id          bigserial PRIMARY KEY,
  business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  parent_id   bigint REFERENCES places(id),   -- checked at the end of each statement, so a whole business can be cleared
  name        text NOT NULL,
  kind        text NOT NULL DEFAULT 'other' CHECK (kind IN ('vault', 'shelf', 'box', 'album', 'page', 'drawer', 'consignment', 'other')),
  notes       text NOT NULL DEFAULT '',
  active      boolean NOT NULL DEFAULT true,
  created_by  bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS places_biz_parent_name ON places (business_id, COALESCE(parent_id, 0), lower(name));

ALTER TABLE items
  ADD COLUMN IF NOT EXISTS place_id bigint REFERENCES places(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS acquired_from text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS acquired_on date,
  ADD COLUMN IF NOT EXISTS consignor_party_id bigint REFERENCES parties(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS consign_terms text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS quantity_item boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS items_place ON items (business_id, place_id);

-- "Vault A › Album 3 › Page 12"
CREATE OR REPLACE FUNCTION place_path(pid bigint) RETURNS text AS $$
  WITH RECURSIVE up(id, parent_id, name, depth) AS (
    SELECT id, parent_id, name, 0 FROM places WHERE id = pid
    UNION ALL SELECT p.id, p.parent_id, p.name, up.depth + 1 FROM places p JOIN up ON p.id = up.parent_id WHERE up.depth < 20
  ) SELECT string_agg(name, ' › ' ORDER BY depth DESC) FROM up;
$$ LANGUAGE sql STABLE;

-- one row per "free-text locations → places" run, so it can be undone
CREATE TABLE IF NOT EXISTS place_runs (
  id          bigserial PRIMARY KEY,
  business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  created_by  bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  items       jsonb NOT NULL,       -- [{ id, place }] products that got a place
  created     jsonb NOT NULL,       -- [place ids] made by this run, deepest last
  undone_at   timestamptz,
  undone_by   bigint REFERENCES users(id) ON DELETE SET NULL
);
