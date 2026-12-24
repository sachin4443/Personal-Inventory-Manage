-- 369numis: each seller's delivery charge, free-delivery threshold and delivery time, shown on the product page and in the cart
-- before the buyer gives any details. Empty (NULL) = not set: the shop says "confirmed on the invoice". Nothing existing changes.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS delivery_charge numeric(14,2);
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS free_delivery_above numeric(14,2);
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS delivery_time text;
