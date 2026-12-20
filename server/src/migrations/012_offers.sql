-- Offers: a discount on one product, a sale on a whole shop, and the royal glass theme for existing sites.
ALTER TABLE items ADD COLUMN IF NOT EXISTS discount_pct numeric(5,2) NOT NULL DEFAULT 0;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS offer_pct numeric(5,2) NOT NULL DEFAULT 0;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS offer_label text NOT NULL DEFAULT '';
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS offer_until date;
-- the logo's colours (deep purple + gold) in the glass style; the admin can change it again in Admin → Theme
UPDATE app_settings SET value = value || '{"preset":"royal-glass","primary":"#3B1F9E","accent":"#D4A537","glass":true}'::jsonb WHERE key = 'theme';
