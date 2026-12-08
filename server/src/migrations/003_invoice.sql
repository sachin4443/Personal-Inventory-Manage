-- Seetaram Hisab 2.2 — online orders wait for approval; the business makes the invoice (GST, delivery charge), previews it and publishes it.

-- bills: delivery charge and how the tax is shown (Tax / GST split into CGST + SGST / IGST)
ALTER TABLE txns ADD COLUMN IF NOT EXISTS delivery numeric(14,2) NOT NULL DEFAULT 0;
ALTER TABLE txns ADD COLUMN IF NOT EXISTS tax_type text NOT NULL DEFAULT 'tax';
DO $$ BEGIN
  ALTER TABLE txns ADD CONSTRAINT txns_tax_type_chk CHECK (tax_type IN ('tax','gst','igst'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- orders keep their own lines (there is no bill until the business makes the invoice)
ALTER TABLE orders ADD COLUMN IF NOT EXISTS lines jsonb NOT NULL DEFAULT '[]';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS items_total numeric(14,2) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS published_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS invoiced_at timestamptz;

-- orders placed before this version already had a bill that the customer received
UPDATE orders o SET
  lines = COALESCE((SELECT json_agg(json_build_object('item_id', l.item_id, 'item_name', l.item_name, 'qty', l.qty, 'rate', l.rate, 'amount', l.amount) ORDER BY l.position)
    FROM txn_lines l WHERE l.txn_id = o.txn_id), '[]')::jsonb,
  items_total = o.total,
  invoiced_at = COALESCE(o.invoiced_at, o.created_at),
  published_at = COALESCE(o.published_at, o.created_at)
WHERE o.txn_id IS NOT NULL AND o.published_at IS NULL AND o.lines = '[]'::jsonb;
