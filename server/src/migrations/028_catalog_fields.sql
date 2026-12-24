-- Phase 1 step 4: banknote and coin fields, highlights, summary, expert flag, and a version of the record on every save.
ALTER TABLE items
  ADD COLUMN IF NOT EXISTS item_type text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS status text,                       -- set by hand only; empty = worked out from stock and shop
  ADD COLUMN IF NOT EXISTS issuer text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS printer text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS prefix text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS inset_letter text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS signatory_title text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS ruler text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS mint_mark text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS metal text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS variety text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS weight_g numeric(10,3),
  ADD COLUMN IF NOT EXISTS diameter_mm numeric(8,2),
  ADD COLUMN IF NOT EXISTS highlights text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS summary text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS expert_flag text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS expert_note text NOT NULL DEFAULT '';

DO $$ BEGIN
  ALTER TABLE items ADD CONSTRAINT items_status_check CHECK (status IS NULL OR status IN ('incoming', 'under_review', 'reserved', 'returned'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE items ADD CONSTRAINT items_expert_flag_check CHECK (expert_flag IN ('', 'doubtful', 'sent', 'cleared'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE items ADD CONSTRAINT items_item_type_check CHECK (item_type IN ('', 'banknote', 'coin', 'set', 'other'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- type from today's category name (only where it is clear)
UPDATE items i SET item_type = lower(c.name) FROM categories c
 WHERE c.id = i.category_id AND i.item_type = '' AND lower(c.name) IN ('banknote', 'coin', 'set', 'other');

-- every version of a product record. Kept when the product is deleted (history).
CREATE TABLE IF NOT EXISTS item_versions (
  id          bigserial PRIMARY KEY,
  business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  item_id     bigint NOT NULL,
  version     int NOT NULL,
  data        jsonb NOT NULL,
  source      text NOT NULL DEFAULT 'system',   -- staff / import / ai / system / baseline
  user_id     bigint REFERENCES users(id) ON DELETE SET NULL,
  at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (item_id, version)
);
CREATE INDEX IF NOT EXISTS item_versions_item ON item_versions (business_id, item_id, version DESC);

-- stock and timestamps change with every sale; they have their own records (stock adjustments, bills)
CREATE OR REPLACE FUNCTION item_record(r items) RETURNS jsonb AS $$
  SELECT to_jsonb(r) - 'stock' - 'updated_at' - 'created_at';
$$ LANGUAGE sql IMMUTABLE;

CREATE OR REPLACE FUNCTION item_version() RETURNS trigger AS $$
DECLARE d jsonb; v int;
BEGIN
  d := item_record(NEW);
  IF TG_OP = 'UPDATE' AND item_record(OLD) = d THEN RETURN NEW; END IF;
  SELECT COALESCE(max(version), 0) + 1 INTO v FROM item_versions WHERE item_id = NEW.id;
  INSERT INTO item_versions(business_id, item_id, version, data, source, user_id)
  VALUES (NEW.business_id, NEW.id, v, d,
          COALESCE(NULLIF(current_setting('app.source', true), ''), 'system'),
          NULLIF(current_setting('app.user_id', true), '')::bigint);
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- the starting point for products that already exist (nothing in them changes)
INSERT INTO item_versions(business_id, item_id, version, data, source)
SELECT i.business_id, i.id, 1, item_record(i), 'baseline' FROM items i
 WHERE NOT EXISTS (SELECT 1 FROM item_versions v WHERE v.item_id = i.id);

DROP TRIGGER IF EXISTS items_version ON items;
CREATE TRIGGER items_version AFTER INSERT OR UPDATE ON items FOR EACH ROW EXECUTE FUNCTION item_version();
