-- Phase 1 step 10: drafts made offline on the phone carry a client key, so a retried upload never makes a second product.
ALTER TABLE items ADD COLUMN IF NOT EXISTS client_key text;
CREATE UNIQUE INDEX IF NOT EXISTS items_client_key ON items (business_id, client_key) WHERE client_key IS NOT NULL;
