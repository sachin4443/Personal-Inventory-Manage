-- Phase 2 step 2: a one-off piece (not a "quantity item") has stock 0 or 1 – it can never be sold twice.
-- The rule lives in the database, so every way of changing stock obeys it (bills, shop invoices, stock adjustments,
-- import), and two sales at the same moment cannot both win (the second waits for the first, then fails).
-- It only checks when stock changes, so older records with odd stock can still be edited.

-- products already counted with a quantity (more than 1, or a part) are quantity items
UPDATE items SET quantity_item = true WHERE NOT quantity_item AND (stock > 1 OR stock <> trunc(stock));

CREATE OR REPLACE FUNCTION one_off_stock() RETURNS trigger AS $$
BEGIN
  IF NEW.quantity_item THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.quantity_item AND NEW.stock > 1 THEN
    RAISE EXCEPTION '"%" has % in stock, so it stays a quantity item. Bring the stock to 1 or 0 first.', NEW.name, trim_scale(NEW.stock)
      USING ERRCODE = 'SH003', DETAIL = NEW.id::text;
  END IF;
  IF TG_OP = 'INSERT' OR NEW.stock IS DISTINCT FROM OLD.stock THEN
    IF NEW.stock < 0 AND (TG_OP = 'INSERT' OR NEW.stock < OLD.stock) THEN
      RAISE EXCEPTION '"%" (%) is already sold – a one-off piece cannot be sold twice.', NEW.name, NEW.code
        USING ERRCODE = 'SH001', DETAIL = NEW.id::text;
    END IF;
    IF NEW.stock <> trunc(NEW.stock) AND NEW.stock BETWEEN 0 AND 1 THEN
      RAISE EXCEPTION '"%" (%) is a one-off piece – its stock is 0 or 1, not a part. If it is sold by quantity, turn on "Quantity item" for it.', NEW.name, NEW.code
        USING ERRCODE = 'SH002', DETAIL = NEW.id::text;
    END IF;
    IF NEW.stock > 1 AND (TG_OP = 'INSERT' OR NEW.stock > OLD.stock) THEN
      RAISE EXCEPTION '"%" (%) is a one-off piece and is already in stock. If you have more than one, turn on "Quantity item" for it.', NEW.name, NEW.code
        USING ERRCODE = 'SH002', DETAIL = NEW.id::text;
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS items_one_off ON items;
CREATE TRIGGER items_one_off BEFORE INSERT OR UPDATE OF stock, quantity_item ON items FOR EACH ROW EXECUTE FUNCTION one_off_stock();
