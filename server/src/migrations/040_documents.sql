-- Phase 3: sales documents. Additive: quotes, proformas, receipts and credit notes; tax code per line; place of supply;
-- due dates; credit on an invoice; optional lock of issued invoices; courier and tracking on orders.
ALTER TABLE items ADD COLUMN IF NOT EXISTS hsn text NOT NULL DEFAULT '';
ALTER TABLE parties ADD COLUMN IF NOT EXISTS state text NOT NULL DEFAULT '';
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS state text NOT NULL DEFAULT '';
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS lock_invoices boolean NOT NULL DEFAULT false;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS payment_days int NOT NULL DEFAULT 0;
ALTER TABLE txns ADD COLUMN IF NOT EXISTS due_date date;
ALTER TABLE txns ADD COLUMN IF NOT EXISTS place_of_supply text NOT NULL DEFAULT '';
ALTER TABLE txns ADD COLUMN IF NOT EXISTS credited numeric(14,2) NOT NULL DEFAULT 0;
ALTER TABLE txn_lines ADD COLUMN IF NOT EXISTS hsn text NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_no text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_url text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipped_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivered_at timestamptz;

CREATE TABLE IF NOT EXISTS documents (
  id              bigserial PRIMARY KEY,
  business_id     bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  kind            text NOT NULL CHECK (kind IN ('quote', 'proforma', 'receipt', 'credit_note')),
  number          text NOT NULL,
  date            date NOT NULL,
  status          text NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'cancelled', 'converted')),
  party_id        bigint REFERENCES parties(id) ON DELETE SET NULL,
  party_name      text NOT NULL DEFAULT '',
  txn_id          bigint REFERENCES txns(id) ON DELETE SET NULL,   -- receipt / credit note: the invoice; quote / proforma: the invoice made from it
  lines           jsonb NOT NULL DEFAULT '[]',
  subtotal        numeric(14,2) NOT NULL DEFAULT 0,
  discount        numeric(14,2) NOT NULL DEFAULT 0,
  discount_type   text NOT NULL DEFAULT 'amount',
  discount_value  numeric(14,2) NOT NULL DEFAULT 0,
  tax_percent     numeric(6,2) NOT NULL DEFAULT 0,
  tax_type        text NOT NULL DEFAULT 'tax',
  tax             numeric(14,2) NOT NULL DEFAULT 0,
  delivery        numeric(14,2) NOT NULL DEFAULT 0,
  total           numeric(14,2) NOT NULL DEFAULT 0,
  amount          numeric(14,2) NOT NULL DEFAULT 0,  -- receipt: money received; credit note: money refunded
  mode            text NOT NULL DEFAULT '',
  restock         boolean NOT NULL DEFAULT false,
  valid_until     date,
  due_date        date,
  place_of_supply text NOT NULL DEFAULT '',
  reason          text NOT NULL DEFAULT '',
  notes           text NOT NULL DEFAULT '',
  created_by      bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  cancelled_at    timestamptz,
  UNIQUE (business_id, kind, number)
);
CREATE INDEX IF NOT EXISTS documents_biz ON documents (business_id, kind, date DESC);
CREATE INDEX IF NOT EXISTS documents_txn ON documents (txn_id);
