-- 369numis 3.1 — one marketplace for every partner, partner order on the home page, shop logos, plans and subscriptions.

ALTER TABLE businesses ADD COLUMN IF NOT EXISTS market_rank int NOT NULL DEFAULT 0;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS market_visible boolean NOT NULL DEFAULT true;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS logo_version int NOT NULL DEFAULT 0;
-- the home page keeps today's order: oldest business first
UPDATE businesses SET market_rank = id WHERE market_rank = 0;

CREATE TABLE IF NOT EXISTS plans (
  id            bigserial PRIMARY KEY,
  name          text NOT NULL,
  description   text NOT NULL DEFAULT '',
  price         numeric(14,2) NOT NULL DEFAULT 0,
  days          int NOT NULL DEFAULT 30 CHECK (days > 0),
  max_products  int NOT NULL DEFAULT 0 CHECK (max_products >= 0),  -- 0 = no limit
  features      jsonb NOT NULL DEFAULT '[]',
  highlight     boolean NOT NULL DEFAULT false,
  active        boolean NOT NULL DEFAULT true,
  sort          int NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id            bigserial PRIMARY KEY,
  business_id   bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  plan_id       bigint REFERENCES plans(id) ON DELETE SET NULL,
  plan_name     text NOT NULL,
  price         numeric(14,2) NOT NULL DEFAULT 0,
  max_products  int NOT NULL DEFAULT 0,
  features      jsonb NOT NULL DEFAULT '[]',
  starts_on     date NOT NULL,
  ends_on       date NOT NULL,
  paid          boolean NOT NULL DEFAULT false,
  note          text NOT NULL DEFAULT '',
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active','cancelled')),
  created_by    bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS subscriptions_biz_idx ON subscriptions (business_id, ends_on DESC);

ALTER TABLE partner_requests ADD COLUMN IF NOT EXISTS plan_id bigint REFERENCES plans(id) ON DELETE SET NULL;

-- a partner asking for a (new) plan from inside the app
CREATE TABLE IF NOT EXISTS plan_requests (
  id           bigserial PRIMARY KEY,
  business_id  bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  plan_id      bigint REFERENCES plans(id) ON DELETE SET NULL,
  user_id      bigint REFERENCES users(id) ON DELETE SET NULL,
  note         text NOT NULL DEFAULT '',
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','done','dismissed')),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS plan_requests_one_pending ON plan_requests (business_id) WHERE status = 'pending';
