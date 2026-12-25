-- 369numis: home tiles and deal buckets, customer reviews, reliable email. Additive only: nothing is dropped or rewritten.

-- List price (MRP) the seller can show struck through, and a "gift-worthy" tag for the Gifts bucket
ALTER TABLE items ADD COLUMN IF NOT EXISTS mrp numeric(12,2);
ALTER TABLE items ADD COLUMN IF NOT EXISTS gift boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS items_gift_idx ON items (business_id) WHERE gift;

-- Star ratings and reviews: one per customer per product; verified when they bought it.
-- status: visible (shown), pending (waits for the seller or admin), hidden (taken down), flagged (kept hidden, marked for a look)
CREATE TABLE IF NOT EXISTS product_reviews (
  id          bigserial PRIMARY KEY,
  business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  item_id     bigint NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  user_id     bigint REFERENCES users(id) ON DELETE SET NULL,
  author      text NOT NULL DEFAULT '',
  rating      smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body        text NOT NULL DEFAULT '',
  verified    boolean NOT NULL DEFAULT false,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('visible', 'pending', 'hidden', 'flagged')),
  reply       text NOT NULL DEFAULT '',
  reply_at    timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS product_reviews_one_each ON product_reviews (item_id, user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS product_reviews_item ON product_reviews (item_id) WHERE status = 'visible';
CREATE INDEX IF NOT EXISTS product_reviews_biz ON product_reviews (business_id, status, created_at DESC);

-- Email: every send is logged; mail that could not go out is retried; bounced or complaining addresses are not mailed again
CREATE TABLE IF NOT EXISTS mail_log (
  id          bigserial PRIMARY KEY,
  at          timestamptz NOT NULL DEFAULT now(),
  to_addr     text NOT NULL,
  subject     text NOT NULL DEFAULT '',
  kind        text NOT NULL DEFAULT 'mail',
  status      text NOT NULL CHECK (status IN ('sent', 'failed', 'queued', 'bounced', 'complained', 'skipped')),
  attempts    int NOT NULL DEFAULT 1,
  error       text NOT NULL DEFAULT '',
  message_id  text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS mail_log_at ON mail_log (at DESC);
CREATE INDEX IF NOT EXISTS mail_log_msg ON mail_log (message_id) WHERE message_id <> '';

CREATE TABLE IF NOT EXISTS mail_queue (
  id          bigserial PRIMARY KEY,
  created_at  timestamptz NOT NULL DEFAULT now(),
  next_at     timestamptz NOT NULL DEFAULT now(),
  attempts    int NOT NULL DEFAULT 0,
  payload     jsonb NOT NULL,
  last_error  text NOT NULL DEFAULT '',
  done_at     timestamptz
);
CREATE INDEX IF NOT EXISTS mail_queue_due ON mail_queue (next_at) WHERE done_at IS NULL;

CREATE TABLE IF NOT EXISTS mail_suppress (
  email       text PRIMARY KEY,
  reason      text NOT NULL,
  at          timestamptz NOT NULL DEFAULT now()
);
