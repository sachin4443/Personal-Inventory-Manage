-- Feedback from shoppers and visitors: "Report a problem", suggestions, the occasional "How's your experience?" and the
-- one-tap rating after a delivery. Additive only. user_id is cleared (SET NULL) when the person deletes their account.
CREATE TABLE IF NOT EXISTS feedback (
  id          BIGSERIAL PRIMARY KEY,
  user_id     BIGINT REFERENCES users(id) ON DELETE SET NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('bug', 'suggestion', 'other', 'sentiment', 'purchase')),
  rating      SMALLINT CHECK (rating BETWEEN 1 AND 5),
  message     TEXT NOT NULL DEFAULT '',
  page        TEXT NOT NULL DEFAULT '',
  order_id    BIGINT,
  screenshot  TEXT,                       -- file name under <dataDir>/feedback/, or NULL
  contact_ok  BOOLEAN NOT NULL DEFAULT false, -- the person agreed to be contacted about it
  lang        TEXT NOT NULL DEFAULT 'en',
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  admin_note  TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS feedback_status_idx ON feedback (status, created_at DESC);
CREATE INDEX IF NOT EXISTS feedback_user_idx ON feedback (user_id);
CREATE UNIQUE INDEX IF NOT EXISTS feedback_purchase_once ON feedback (user_id, order_id) WHERE kind = 'purchase' AND user_id IS NOT NULL;
