-- The "369NUMIS — Ask anything" assistant. Additive only.
-- assistant_kb: questions and answers the site admin writes (store help or collector guidance), in English with
--   optional Hindi and Hinglish; the assistant reads them before the built-in guide.
-- assistant_unanswered: questions the assistant could not answer well (no match, low confidence, out of scope,
--   valuation / authenticity asks, AI failure), so the admin can add an answer. The question text only: no name,
--   email or IP. thread_id is cleared when the chat goes.
-- chat_messages.source: where a reply came from ('store' facts, the collector 'guide', the 'team', or 'mixed');
-- chat_messages.cards: product cards shown with a reply (id, name, price, state, photo, link) – public facts only.
CREATE TABLE IF NOT EXISTS assistant_kb (
  id          BIGSERIAL PRIMARY KEY,
  topic       TEXT NOT NULL DEFAULT 'store' CHECK (topic IN ('store', 'learn')),
  question    TEXT NOT NULL,
  keywords    TEXT NOT NULL DEFAULT '',
  answer_en   TEXT NOT NULL,
  answer_hi   TEXT NOT NULL DEFAULT '',
  answer_hl   TEXT NOT NULL DEFAULT '',
  link        TEXT NOT NULL DEFAULT '',
  active      BOOLEAN NOT NULL DEFAULT true,
  updated_by  BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS assistant_kb_active_idx ON assistant_kb (active, topic);

CREATE TABLE IF NOT EXISTS assistant_unanswered (
  id          BIGSERIAL PRIMARY KEY,
  business_id BIGINT REFERENCES businesses(id) ON DELETE CASCADE,
  thread_id   BIGINT REFERENCES chat_threads(id) ON DELETE SET NULL,
  question    TEXT NOT NULL,
  lang        TEXT NOT NULL DEFAULT 'en',
  reason      TEXT NOT NULL DEFAULT 'no_match' CHECK (reason IN ('no_match', 'low_confidence', 'out_of_scope', 'valuation', 'authenticity', 'private', 'ai_failed')),
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'answered', 'dismissed')),
  kb_id       BIGINT REFERENCES assistant_kb(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS assistant_unanswered_status_idx ON assistant_unanswered (status, created_at DESC);

ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT '';
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS cards JSONB NOT NULL DEFAULT '[]';
