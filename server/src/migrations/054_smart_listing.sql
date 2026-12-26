-- 369numis AI Smart Listing: search-engine words and tags for a product (all optional; additive only)
ALTER TABLE items ADD COLUMN IF NOT EXISTS seo_title text;
ALTER TABLE items ADD COLUMN IF NOT EXISTS seo_description text;
ALTER TABLE items ADD COLUMN IF NOT EXISTS alt_text text;
ALTER TABLE items ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}';
