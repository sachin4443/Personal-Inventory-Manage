-- Phase 1 step 3: item IDs are never reused, old codes are kept, re-ID runs can be undone.
ALTER TABLE items ADD COLUMN IF NOT EXISTS legacy_code text NOT NULL DEFAULT '';

-- every code an item stopped using (item deleted, or its code changed). A new item may not take one of these.
CREATE TABLE IF NOT EXISTS retired_codes (
  business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  code        text NOT NULL,
  item_id     bigint,               -- the item that used it (that same item may take it back, e.g. on undo)
  retired_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS retired_codes_biz_code ON retired_codes (business_id, lower(code));

CREATE OR REPLACE FUNCTION retire_item_code() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.code <> '' THEN
      INSERT INTO retired_codes(business_id, code, item_id) VALUES (OLD.business_id, OLD.code, OLD.id) ON CONFLICT DO NOTHING;
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.code IS DISTINCT FROM OLD.code AND OLD.code <> '' THEN
    INSERT INTO retired_codes(business_id, code, item_id) VALUES (OLD.business_id, OLD.code, OLD.id) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS items_retire_code ON items;
CREATE TRIGGER items_retire_code AFTER DELETE OR UPDATE OF code ON items FOR EACH ROW EXECUTE FUNCTION retire_item_code();

-- one row per "change item IDs to the new format" run, with every old → new code, so it can be undone
CREATE TABLE IF NOT EXISTS reid_runs (
  id          bigserial PRIMARY KEY,
  business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  created_by  bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  changes     jsonb NOT NULL,       -- [{ id, from, to, legacyBefore }]
  undone_at   timestamptz,
  undone_by   bigint REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS reid_runs_biz ON reid_runs (business_id, created_at DESC);
