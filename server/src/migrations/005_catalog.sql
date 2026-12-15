-- Seetaram Hisab 2.4 — sub categories, and faster product filters.

-- a sub category is a category with a parent (one level deep)
ALTER TABLE categories ADD COLUMN IF NOT EXISTS parent_id bigint REFERENCES categories(id) ON DELETE CASCADE;
-- the same name may now exist under different parents ("Republic" under Coin and under Banknote)
ALTER TABLE categories DROP CONSTRAINT IF EXISTS categories_business_id_name_key;
CREATE UNIQUE INDEX IF NOT EXISTS categories_name_uq ON categories (business_id, COALESCE(parent_id, 0), lower(name));
CREATE INDEX IF NOT EXISTS categories_parent_idx ON categories (parent_id);

ALTER TABLE items ADD COLUMN IF NOT EXISTS subcategory_id bigint REFERENCES categories(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS items_cat_idx ON items (business_id, category_id, subcategory_id);
CREATE INDEX IF NOT EXISTS items_created_idx ON items (business_id, created_at);
CREATE INDEX IF NOT EXISTS files_owner_idx ON files (business_id, owner_type, owner_id, kind);
