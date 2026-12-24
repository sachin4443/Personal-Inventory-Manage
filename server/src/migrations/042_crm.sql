-- Growth: customer consent, server-side wishlist with stock/price alerts, leads with a pipeline and one timeline. Additive.
ALTER TABLE users ADD COLUMN IF NOT EXISTS marketing_consent boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS marketing_consent_at timestamptz;
ALTER TABLE parties ADD COLUMN IF NOT EXISTS consent text NOT NULL DEFAULT 'none' CHECK (consent IN ('none', 'email', 'whatsapp', 'both'));
ALTER TABLE parties ADD COLUMN IF NOT EXISTS consent_note text NOT NULL DEFAULT '';
ALTER TABLE parties ADD COLUMN IF NOT EXISTS consent_at timestamptz;

CREATE TABLE IF NOT EXISTS wishlists (
  user_id      bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id      bigint NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  business_id  bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  seen_price   numeric(14,2),
  seen_in_stock boolean NOT NULL DEFAULT true,
  alerted_at   timestamptz,
  PRIMARY KEY (user_id, item_id)
);
CREATE INDEX IF NOT EXISTS wishlists_item ON wishlists (item_id);
CREATE INDEX IF NOT EXISTS wishlists_biz ON wishlists (business_id);

CREATE TABLE IF NOT EXISTS leads (
  id            bigserial PRIMARY KEY,
  business_id   bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  party_id      bigint REFERENCES parties(id) ON DELETE SET NULL,
  user_id       bigint REFERENCES users(id) ON DELETE SET NULL,
  item_id       bigint REFERENCES items(id) ON DELETE SET NULL,
  name          text NOT NULL DEFAULT '',
  phone         text NOT NULL DEFAULT '',
  email         text NOT NULL DEFAULT '',
  source        text NOT NULL CHECK (source IN ('wishlist', 'new_stock', 'win_back', 'enquiry', 'chat', 'manual')),
  score         int NOT NULL DEFAULT 0 CHECK (score BETWEEN 0 AND 100),
  reason        text NOT NULL DEFAULT '',
  draft         text NOT NULL DEFAULT '',
  stage         text NOT NULL DEFAULT 'new' CHECK (stage IN ('new', 'contacted', 'negotiating', 'won', 'lost')),
  lost_reason   text NOT NULL DEFAULT '',
  value         numeric(14,2),
  assigned_to   bigint REFERENCES users(id) ON DELETE SET NULL,
  next_action_at timestamptz,
  dedupe_key    text,
  created_by    bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  closed_at     timestamptz
);
CREATE INDEX IF NOT EXISTS leads_biz_stage ON leads (business_id, stage);
CREATE UNIQUE INDEX IF NOT EXISTS leads_open_dedupe ON leads (business_id, dedupe_key) WHERE dedupe_key IS NOT NULL AND stage IN ('new', 'contacted', 'negotiating');

-- one thread per lead: notes, stage changes, messages sent (email / WhatsApp / in-app) and replies typed in
CREATE TABLE IF NOT EXISTS lead_events (
  id         bigserial PRIMARY KEY,
  lead_id    bigint NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  at         timestamptz NOT NULL DEFAULT now(),
  user_id    bigint REFERENCES users(id) ON DELETE SET NULL,
  kind       text NOT NULL CHECK (kind IN ('created', 'note', 'stage', 'sent', 'reply', 'reminder', 'chat')),
  channel    text NOT NULL DEFAULT '' CHECK (channel IN ('', 'email', 'whatsapp', 'app', 'phone', 'chat')),
  text       text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS lead_events_lead ON lead_events (lead_id, at);
