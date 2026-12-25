-- Partner plans with monthly / yearly billing and perks, verified sellers, featured items. Additive only:
-- no column is dropped or renamed and no row is changed. The four standard plans are added by the admin
-- (Partners & plans → "Add the 4 standard plans"), never by this migration.

ALTER TABLE plans ADD COLUMN IF NOT EXISTS tier            int NOT NULL DEFAULT 0;           -- 1 = lowest … 4 = highest
ALTER TABLE plans ADD COLUMN IF NOT EXISTS price_year      numeric(14,2);                    -- NULL = no yearly billing
ALTER TABLE plans ADD COLUMN IF NOT EXISTS photos_per_item int NOT NULL DEFAULT 0;           -- 0 = no limit
ALTER TABLE plans ADD COLUMN IF NOT EXISTS boost           int NOT NULL DEFAULT 0 CHECK (boost BETWEEN 0 AND 100);  -- home page boost, capped by curation settings
ALTER TABLE plans ADD COLUMN IF NOT EXISTS featured_slots  int NOT NULL DEFAULT 0 CHECK (featured_slots >= 0);
ALTER TABLE plans ADD COLUMN IF NOT EXISTS commission_pct  numeric(5,2) NOT NULL DEFAULT 0 CHECK (commission_pct BETWEEN 0 AND 100);
ALTER TABLE plans ADD COLUMN IF NOT EXISTS analytics       text NOT NULL DEFAULT 'basic';    -- basic / standard / advanced / full
ALTER TABLE plans ADD COLUMN IF NOT EXISTS verified_badge  boolean NOT NULL DEFAULT false;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS customization   boolean NOT NULL DEFAULT false;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS support         text NOT NULL DEFAULT 'email';    -- email / chat / phone / dedicated
ALTER TABLE plans ADD COLUMN IF NOT EXISTS trial_days      int NOT NULL DEFAULT 0 CHECK (trial_days BETWEEN 0 AND 90);

-- what the partner got when the plan was given (a later change to the plan does not change a running subscription)
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS billing text NOT NULL DEFAULT 'custom';  -- monthly / yearly / trial / custom
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS perks   jsonb NOT NULL DEFAULT '{}';
ALTER TABLE plan_requests ADD COLUMN IF NOT EXISTS billing text NOT NULL DEFAULT 'monthly';

-- a seller the site admin has checked (shown as "Verified seller"; also given by a plan with a verified badge)
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS verified boolean NOT NULL DEFAULT false;
-- a partner's own picks for the home page ("Partner picks"), limited by the plan's featured slots
ALTER TABLE items ADD COLUMN IF NOT EXISTS featured boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS items_featured ON items (business_id) WHERE featured;
ALTER TABLE partner_requests ADD COLUMN IF NOT EXISTS billing text NOT NULL DEFAULT 'custom';
