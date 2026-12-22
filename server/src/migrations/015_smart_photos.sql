-- 369numis AI Smart Photo: the untouched original is kept next to the edited display photo
ALTER TABLE files DROP CONSTRAINT IF EXISTS files_kind_check;
ALTER TABLE files ADD CONSTRAINT files_kind_check CHECK (kind IN ('photo','bill','doc','original'));
ALTER TABLE files ADD COLUMN IF NOT EXISTS original_id bigint;
ALTER TABLE files DROP CONSTRAINT IF EXISTS files_original_fk;
ALTER TABLE files ADD CONSTRAINT files_original_fk FOREIGN KEY (original_id) REFERENCES files(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE files ADD COLUMN IF NOT EXISTS position integer NOT NULL DEFAULT 0;
ALTER TABLE files ADD COLUMN IF NOT EXISTS upload_key text;
ALTER TABLE files ADD COLUMN IF NOT EXISTS meta jsonb;
CREATE UNIQUE INDEX IF NOT EXISTS files_upload_key ON files (business_id, upload_key) WHERE upload_key IS NOT NULL;

-- AI checks of item descriptions: nothing changes until someone approves; every change can be undone
CREATE TABLE IF NOT EXISTS ai_suggestions (
  id          bigserial PRIMARY KEY,
  business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  item_id     bigint NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  field       text NOT NULL DEFAULT 'description',
  old_value   text NOT NULL DEFAULT '',
  new_value   text NOT NULL DEFAULT '',
  reason      text NOT NULL DEFAULT '',
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','stale','undone')),
  by_ai       text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now(),
  decided_by  bigint REFERENCES users(id) ON DELETE SET NULL,
  decided_at  timestamptz
);
CREATE INDEX IF NOT EXISTS ai_suggestions_biz ON ai_suggestions (business_id, status, id);
