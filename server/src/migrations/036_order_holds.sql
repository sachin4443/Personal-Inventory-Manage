-- Phase 2 step 3: a shop order holds its one-off pieces while it waits for confirmation. Nobody else can order or
-- bill a held piece. The hold ends when the order is invoiced (sold) or cancelled, or when its time runs out.
-- Additive: a new table and one business setting.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS order_hold_days int NOT NULL DEFAULT 3;
DO $$ BEGIN
  ALTER TABLE businesses ADD CONSTRAINT businesses_hold_days_chk CHECK (order_hold_days BETWEEN 1 AND 30);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS order_holds (
  id           bigserial PRIMARY KEY,
  business_id  bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  order_id     bigint NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  item_id      bigint NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  until        timestamptz NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  released_at  timestamptz,
  released_why text CHECK (released_why IN ('invoiced', 'cancelled', 'renewed', 'removed'))
);
-- an active hold is: released_at IS NULL AND until > now()
CREATE INDEX IF NOT EXISTS order_holds_item ON order_holds (item_id) WHERE released_at IS NULL;
CREATE INDEX IF NOT EXISTS order_holds_order ON order_holds (order_id);
