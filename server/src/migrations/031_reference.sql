-- Phase 1 step 8: reference library (approved note/coin types, signatories, printers, with source and licence)
-- and grading guide (text and your own or licensed photos per type and grade). Additive; one CHECK widened.
CREATE TABLE IF NOT EXISTS ref_entries (
  id           bigserial PRIMARY KEY,
  business_id  bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('note_type', 'coin_type', 'signatory', 'printer')),
  title        text NOT NULL,
  country      text NOT NULL DEFAULT '',
  denomination text NOT NULL DEFAULT '',
  year_from    int,
  year_to      int,
  details      jsonb NOT NULL DEFAULT '{}',   -- field → value the entry confirms (governor, printer, metal, mint_mark ...)
  source       text NOT NULL DEFAULT '',      -- book, catalogue page, own records
  licence      text NOT NULL DEFAULT '',      -- own work / licensed / public domain + note
  notes        text NOT NULL DEFAULT '',
  status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'retired')),
  created_by   bigint REFERENCES users(id) ON DELETE SET NULL,
  approved_by  bigint REFERENCES users(id) ON DELETE SET NULL,
  approved_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ref_entries_biz ON ref_entries (business_id, status, kind);

CREATE TABLE IF NOT EXISTS grade_guide (
  id          bigserial PRIMARY KEY,
  business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  item_type   text NOT NULL CHECK (item_type IN ('banknote', 'coin')),
  grade       text NOT NULL,
  description text NOT NULL DEFAULT '',
  source      text NOT NULL DEFAULT '',
  licence     text NOT NULL DEFAULT '',
  status      text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved')),
  approved_by bigint REFERENCES users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, item_type, grade)
);

ALTER TABLE ai_proposals ADD COLUMN IF NOT EXISTS ref_id bigint;

ALTER TABLE files DROP CONSTRAINT IF EXISTS files_owner_type_check;
ALTER TABLE files ADD CONSTRAINT files_owner_type_check CHECK (owner_type IN ('item', 'txn', 'party', 'expense', 'grade_guide'));
