-- Phase 1 step 6: whole-stock AI scan, one product at a time in the background; state in the database so it carries on after a restart.
CREATE TABLE IF NOT EXISTS ai_batches (
  id          bigserial PRIMARY KEY,
  business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  created_by  bigint REFERENCES users(id) ON DELETE SET NULL,
  scope       jsonb NOT NULL DEFAULT '{}',
  status      text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'paused', 'cancelled', 'done', 'budget_stop', 'stopped')),
  total       int NOT NULL DEFAULT 0,
  last_error  text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE INDEX IF NOT EXISTS ai_batches_biz ON ai_batches (business_id, id DESC);
CREATE INDEX IF NOT EXISTS ai_batches_running ON ai_batches (status) WHERE status = 'running';

CREATE TABLE IF NOT EXISTS ai_batch_items (
  batch_id    bigint NOT NULL REFERENCES ai_batches(id) ON DELETE CASCADE,
  item_id     bigint NOT NULL,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'working', 'done', 'failed', 'skipped')),
  tries       int NOT NULL DEFAULT 0,
  run_id      bigint,
  error       text NOT NULL DEFAULT '',
  started_at  timestamptz,
  finished_at timestamptz,
  PRIMARY KEY (batch_id, item_id)
);
CREATE INDEX IF NOT EXISTS ai_batch_items_next ON ai_batch_items (batch_id, status, item_id);
