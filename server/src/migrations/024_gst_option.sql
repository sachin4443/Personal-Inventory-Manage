-- 369numis: optional GST on a seller's prices, shown to buyers in the cart (additive, nullable: nothing changes until a seller sets it).
-- gst_percent NULL or 0 = no GST; gst_included = prices already include it (shown as "incl. GST"), else it is added on the items.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS gst_percent numeric(5,2);
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS gst_included boolean NOT NULL DEFAULT false;
