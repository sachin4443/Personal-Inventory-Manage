-- Phase 2 step 4: every product gets a random QR token for its label (not its number, so a label tells nothing about
-- the stock). Additive: one new column, filled for existing products, and set by itself for new ones.
ALTER TABLE items ADD COLUMN IF NOT EXISTS qr_token text;

CREATE OR REPLACE FUNCTION new_qr_token() RETURNS text LANGUAGE plpgsql AS $$
DECLARE t text;
BEGIN
  LOOP
    -- 12 characters from a 31-letter alphabet without look-alikes (no 0/O, 1/I/L): about 60 bits
    SELECT string_agg(substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + floor(random() * 31)::int, 1), '') INTO t FROM generate_series(1, 12);
    EXIT WHEN NOT EXISTS (SELECT 1 FROM items WHERE qr_token = t);
  END LOOP;
  RETURN t;
END $$;

-- the token is not part of the product's history (a label is not a change to the product)
CREATE OR REPLACE FUNCTION item_record(r items) RETURNS jsonb AS $$
  SELECT to_jsonb(r) - 'stock' - 'updated_at' - 'created_at' - 'qr_token';
$$ LANGUAGE sql IMMUTABLE;

UPDATE items SET qr_token = new_qr_token() WHERE qr_token IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS items_qr_token ON items (qr_token);

CREATE OR REPLACE FUNCTION item_qr_token() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.qr_token IS NULL THEN NEW.qr_token := new_qr_token(); END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS items_qr_token ON items;
CREATE TRIGGER items_qr_token BEFORE INSERT OR UPDATE OF qr_token ON items FOR EACH ROW EXECUTE FUNCTION item_qr_token();
