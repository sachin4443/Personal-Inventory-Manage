-- Phase 1 step 5: one AI read of a product (raw answer kept) and one proposal per field, decided by staff.
CREATE TABLE IF NOT EXISTS ai_runs (
  id             bigserial PRIMARY KEY,
  business_id    bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  item_id        bigint NOT NULL,
  batch_id       bigint,
  provider       text NOT NULL DEFAULT '',
  model          text NOT NULL DEFAULT '',
  prompt_version text NOT NULL DEFAULT '',
  status         text NOT NULL DEFAULT 'done' CHECK (status IN ('done', 'failed')),
  raw_output     jsonb,
  error          text NOT NULL DEFAULT '',
  file_ids       bigint[] NOT NULL DEFAULT '{}',
  created_by     bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_runs_item ON ai_runs (business_id, item_id, id DESC);

CREATE TABLE IF NOT EXISTS ai_proposals (
  id          bigserial PRIMARY KEY,
  business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  run_id      bigint NOT NULL REFERENCES ai_runs(id) ON DELETE CASCADE,
  item_id     bigint NOT NULL,
  field       text NOT NULL,
  old_value   text NOT NULL DEFAULT '',
  proposed    text NOT NULL DEFAULT '',
  confidence  numeric(4,3) NOT NULL DEFAULT 0,
  basis       text NOT NULL DEFAULT 'inferred' CHECK (basis IN ('read', 'matched', 'inferred', 'unknown')),
  note        text NOT NULL DEFAULT '',
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'edited', 'rejected', 'stale')),
  final_value text,
  decided_by  bigint REFERENCES users(id) ON DELETE SET NULL,
  decided_at  timestamptz
);
CREATE INDEX IF NOT EXISTS ai_proposals_queue ON ai_proposals (business_id, status, item_id);
CREATE INDEX IF NOT EXISTS ai_proposals_item ON ai_proposals (item_id, status);
