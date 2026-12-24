-- Shop chat: a customer (signed in or not) asks; the assistant answers from public facts and the customer's own
-- orders only; anything else goes to staff, who reply in the same thread. Additive.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS chat_enabled boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS chat_threads (
  id           bigserial PRIMARY KEY,
  business_id  bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id      bigint REFERENCES users(id) ON DELETE SET NULL,
  visitor_key  text NOT NULL,                  -- random secret kept by the visitor's browser; the only way to open the thread without an account
  name         text NOT NULL DEFAULT '',
  contact      text NOT NULL DEFAULT '',        -- email or mobile the visitor left for the reply
  status       text NOT NULL DEFAULT 'bot' CHECK (status IN ('bot', 'waiting', 'staff', 'closed')),
  lead_id      bigint REFERENCES leads(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  customer_seen_at timestamptz,
  staff_seen_at    timestamptz
);
CREATE INDEX IF NOT EXISTS chat_threads_biz ON chat_threads (business_id, status, updated_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS chat_threads_key ON chat_threads (visitor_key);

CREATE TABLE IF NOT EXISTS chat_messages (
  id         bigserial PRIMARY KEY,
  thread_id  bigint NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
  at         timestamptz NOT NULL DEFAULT now(),
  sender     text NOT NULL CHECK (sender IN ('customer', 'bot', 'staff')),
  user_id    bigint REFERENCES users(id) ON DELETE SET NULL,
  text       text NOT NULL,
  intent     text NOT NULL DEFAULT '',
  links      jsonb NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS chat_messages_thread ON chat_messages (thread_id, id);
