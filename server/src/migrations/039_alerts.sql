-- Phase 2 step 7: inventory alerts. Additive: alert settings per business, a "listed on" date per product.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS alert_ageing_days int NOT NULL DEFAULT 180;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS alert_unlisted_days int NOT NULL DEFAULT 14;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS alert_daily boolean NOT NULL DEFAULT true;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS alert_summary_on date;
DO $$ BEGIN
  ALTER TABLE businesses ADD CONSTRAINT businesses_alert_days_chk CHECK (alert_ageing_days BETWEEN 1 AND 3650 AND alert_unlisted_days BETWEEN 1 AND 365);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE items ADD COLUMN IF NOT EXISTS listed_on timestamptz;

-- "listed on" is bookkeeping, not a product detail: keep it out of the product history
CREATE OR REPLACE FUNCTION item_record(r items) RETURNS jsonb AS $$
  SELECT to_jsonb(r) - 'stock' - 'updated_at' - 'created_at' - 'qr_token' - 'listed_on';
$$ LANGUAGE sql IMMUTABLE;

CREATE OR REPLACE FUNCTION item_listed_on() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.in_shop AND NEW.listed_on IS NULL THEN NEW.listed_on := now(); END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS items_listed_on ON items;
CREATE TRIGGER items_listed_on BEFORE INSERT OR UPDATE OF in_shop ON items FOR EACH ROW EXECUTE FUNCTION item_listed_on();

-- existing products in the shop: the first time their history shows them in the shop, else when they were added
UPDATE items i SET listed_on = COALESCE(
  (SELECT min(v.at) FROM item_versions v WHERE v.item_id = i.id AND (v.data->>'in_shop')::boolean), i.created_at)
WHERE i.in_shop AND i.listed_on IS NULL;
