-- Phase 1 step 1: every AI call is logged (who, which feature, which service and model, tokens, cost in rupees when
-- the owner has entered the service's prices). The monthly budget in Admin uses this table.
CREATE TABLE IF NOT EXISTS ai_usage (
  id             bigserial PRIMARY KEY,
  at             timestamptz NOT NULL DEFAULT now(),
  user_id        bigint REFERENCES users(id) ON DELETE SET NULL,
  business_id    bigint REFERENCES businesses(id) ON DELETE SET NULL,
  feature        text NOT NULL DEFAULT 'other',
  prompt_version text NOT NULL DEFAULT '',
  provider       text NOT NULL,
  model          text NOT NULL DEFAULT '',
  ok             boolean NOT NULL DEFAULT true,
  tokens_in      integer NOT NULL DEFAULT 0,
  tokens_out     integer NOT NULL DEFAULT 0,
  cost_inr       numeric(12,4),
  error          text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ai_usage_at ON ai_usage (at);
