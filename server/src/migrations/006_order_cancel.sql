-- Cancelled orders keep why and when they were cancelled, so the customer sees the reason and the order can be reopened.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancel_reason text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;
