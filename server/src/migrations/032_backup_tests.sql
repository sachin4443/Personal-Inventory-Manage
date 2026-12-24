-- Phase 1 step 11: restore tests and the off-site copy of backups. Additive.
CREATE TABLE IF NOT EXISTS backup_tests (
  id          bigserial PRIMARY KEY,
  business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  backup_id   bigint,
  backup_name text NOT NULL DEFAULT '',
  ok          boolean NOT NULL,
  trigger     text NOT NULL DEFAULT 'manual',   -- manual | monthly
  summary     text NOT NULL DEFAULT '',
  details     jsonb NOT NULL DEFAULT '{}',
  ms          int NOT NULL DEFAULT 0,
  created_by  bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS backup_tests_biz ON backup_tests (business_id, id DESC);
ALTER TABLE backups ADD COLUMN IF NOT EXISTS copied_to text NOT NULL DEFAULT '';
ALTER TABLE backups ADD COLUMN IF NOT EXISTS copy_error text NOT NULL DEFAULT '';
