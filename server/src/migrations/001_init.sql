-- Seetaram Hisab 2.0 — initial schema (PostgreSQL 12+)

CREATE TABLE IF NOT EXISTS app_settings (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id              bigserial PRIMARY KEY,
  email           text NOT NULL UNIQUE,
  name            text NOT NULL DEFAULT '',
  phone           text NOT NULL DEFAULT '',
  is_admin        boolean NOT NULL DEFAULT false,
  status          text NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  pin_hash        text,
  pin_failed      int NOT NULL DEFAULT 0,
  pin_locked_until timestamptz,
  email_reminders boolean NOT NULL DEFAULT true,
  theme_mode      text NOT NULL DEFAULT 'system',
  current_business_id bigint,
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_login_at   timestamptz
);

CREATE TABLE IF NOT EXISTS otp_codes (
  id          bigserial PRIMARY KEY,
  email       text NOT NULL,
  purpose     text NOT NULL,
  code_hash   text NOT NULL,
  attempts    int NOT NULL DEFAULT 0,
  payload     jsonb NOT NULL DEFAULT '{}'::jsonb,
  expires_at  timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS otp_codes_email_idx ON otp_codes (email, created_at DESC);

CREATE TABLE IF NOT EXISTS sessions (
  id           bigserial PRIMARY KEY,
  user_id      bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   text NOT NULL UNIQUE,
  method       text NOT NULL DEFAULT 'otp',
  device_name  text NOT NULL DEFAULT '',
  ip           text NOT NULL DEFAULT '',
  user_agent   text NOT NULL DEFAULT '',
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);

-- Login methods added after the first sign-in: browser passkeys (WebAuthn) and Android fingerprint devices.
CREATE TABLE IF NOT EXISTS auth_devices (
  id             bigserial PRIMARY KEY,
  user_id        bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind           text NOT NULL CHECK (kind IN ('webauthn','android')),
  name           text NOT NULL DEFAULT '',
  credential_id  text UNIQUE,
  public_key     text,
  counter        bigint NOT NULL DEFAULT 0,
  transports     jsonb NOT NULL DEFAULT '[]'::jsonb,
  secret_hash    text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  last_used_at   timestamptz
);
CREATE INDEX IF NOT EXISTS auth_devices_user_idx ON auth_devices (user_id);

CREATE TABLE IF NOT EXISTS auth_challenges (
  id          bigserial PRIMARY KEY,
  user_id     bigint REFERENCES users(id) ON DELETE CASCADE,
  purpose     text NOT NULL,
  challenge   text NOT NULL,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS businesses (
  id              bigserial PRIMARY KEY,
  name            text NOT NULL,
  owner_user_id   bigint NOT NULL REFERENCES users(id),
  address         text NOT NULL DEFAULT '',
  phone           text NOT NULL DEFAULT '',
  email           text NOT NULL DEFAULT '',
  gstin           text NOT NULL DEFAULT '',
  whatsapp        text NOT NULL DEFAULT '',
  currency        text NOT NULL DEFAULT '₹',
  invoice_prefix  text NOT NULL DEFAULT 'INV-',
  purchase_prefix text NOT NULL DEFAULT 'PUR-',
  invoice_terms   text NOT NULL DEFAULT 'Thank you for your business!',
  low_stock_default numeric(14,3) NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS memberships (
  business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id     bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        text NOT NULL CHECK (role IN ('owner','manager','staff','viewer')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, user_id)
);

CREATE TABLE IF NOT EXISTS invites (
  id          bigserial PRIMARY KEY,
  business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  email       text NOT NULL,
  role        text NOT NULL CHECK (role IN ('manager','staff','viewer')),
  created_by  bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz,
  UNIQUE (business_id, email)
);

CREATE TABLE IF NOT EXISTS counters (
  business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  key         text NOT NULL,
  next_value  bigint NOT NULL DEFAULT 1,
  PRIMARY KEY (business_id, key)
);

CREATE TABLE IF NOT EXISTS categories (
  id          bigserial PRIMARY KEY,
  business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name        text NOT NULL,
  color       text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, name)
);

CREATE TABLE IF NOT EXISTS parties (
  id              bigserial PRIMARY KEY,
  business_id     bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  type            text NOT NULL DEFAULT 'customer' CHECK (type IN ('customer','vendor','both')),
  name            text NOT NULL,
  phone           text NOT NULL DEFAULT '',
  email           text NOT NULL DEFAULT '',
  address         text NOT NULL DEFAULT '',
  gstin           text NOT NULL DEFAULT '',
  opening_balance numeric(14,2) NOT NULL DEFAULT 0, -- + they owe us, - we owe them
  notes           text NOT NULL DEFAULT '',
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS parties_biz_idx ON parties (business_id, name);

CREATE TABLE IF NOT EXISTS items (
  id          bigserial PRIMARY KEY,
  business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  code        text NOT NULL,
  name        text NOT NULL,
  category_id bigint REFERENCES categories(id) ON DELETE SET NULL,
  unit        text NOT NULL DEFAULT 'pcs',
  description text NOT NULL DEFAULT '',
  cost_price  numeric(14,2) NOT NULL DEFAULT 0,
  sale_price  numeric(14,2) NOT NULL DEFAULT 0,
  stock       numeric(14,3) NOT NULL DEFAULT 0,
  min_stock   numeric(14,3) NOT NULL DEFAULT 0,
  location    text NOT NULL DEFAULT '',
  notes       text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, code)
);
CREATE INDEX IF NOT EXISTS items_biz_idx ON items (business_id, name);

-- Purchases and sales (one bill with many lines).
CREATE TABLE IF NOT EXISTS txns (
  id             bigserial PRIMARY KEY,
  business_id    bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  type           text NOT NULL CHECK (type IN ('purchase','sale')),
  number         text NOT NULL,
  date           date NOT NULL,
  party_id       bigint REFERENCES parties(id) ON DELETE SET NULL,
  party_name     text NOT NULL DEFAULT '',
  subtotal       numeric(14,2) NOT NULL DEFAULT 0,
  discount_type  text NOT NULL DEFAULT 'amount' CHECK (discount_type IN ('amount','percent')),
  discount_value numeric(14,2) NOT NULL DEFAULT 0,
  discount       numeric(14,2) NOT NULL DEFAULT 0,
  tax_percent    numeric(6,2) NOT NULL DEFAULT 0,
  tax            numeric(14,2) NOT NULL DEFAULT 0,
  total          numeric(14,2) NOT NULL DEFAULT 0,
  paid           numeric(14,2) NOT NULL DEFAULT 0,
  payment_mode   text NOT NULL DEFAULT 'cash',
  notes          text NOT NULL DEFAULT '',
  created_by     bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, type, number)
);
CREATE INDEX IF NOT EXISTS txns_biz_idx ON txns (business_id, type, date DESC);
CREATE INDEX IF NOT EXISTS txns_party_idx ON txns (party_id);

CREATE TABLE IF NOT EXISTS txn_lines (
  id        bigserial PRIMARY KEY,
  txn_id    bigint NOT NULL REFERENCES txns(id) ON DELETE CASCADE,
  item_id   bigint REFERENCES items(id) ON DELETE SET NULL,
  item_name text NOT NULL,
  qty       numeric(14,3) NOT NULL,
  rate      numeric(14,2) NOT NULL,
  cost      numeric(14,2) NOT NULL DEFAULT 0, -- cost price at the time of a sale (profit)
  amount    numeric(14,2) NOT NULL,
  position  int NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS txn_lines_txn_idx ON txn_lines (txn_id);
CREATE INDEX IF NOT EXISTS txn_lines_item_idx ON txn_lines (item_id);

-- Money received from customers (in) or paid to vendors (out); khata.
CREATE TABLE IF NOT EXISTS payments (
  id          bigserial PRIMARY KEY,
  business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  party_id    bigint NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
  direction   text NOT NULL CHECK (direction IN ('in','out')),
  amount      numeric(14,2) NOT NULL CHECK (amount > 0),
  date        date NOT NULL,
  mode        text NOT NULL DEFAULT 'cash',
  note        text NOT NULL DEFAULT '',
  created_by  bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payments_party_idx ON payments (party_id);

CREATE TABLE IF NOT EXISTS expenses (
  id          bigserial PRIMARY KEY,
  business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  category    text NOT NULL DEFAULT 'General',
  amount      numeric(14,2) NOT NULL CHECK (amount > 0),
  date        date NOT NULL,
  mode        text NOT NULL DEFAULT 'cash',
  note        text NOT NULL DEFAULT '',
  created_by  bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS stock_adjustments (
  id          bigserial PRIMARY KEY,
  business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  item_id     bigint NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  qty         numeric(14,3) NOT NULL,
  reason      text NOT NULL DEFAULT '',
  date        date NOT NULL,
  created_by  bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS files (
  id          bigserial PRIMARY KEY,
  business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  owner_type  text NOT NULL CHECK (owner_type IN ('item','txn','party','expense')),
  owner_id    bigint NOT NULL,
  kind        text NOT NULL DEFAULT 'photo' CHECK (kind IN ('photo','bill','doc')),
  name        text NOT NULL,
  mime        text NOT NULL,
  size        bigint NOT NULL,
  path        text NOT NULL,
  thumb_path  text,
  caption     text NOT NULL DEFAULT '',
  created_by  bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS files_owner_idx ON files (business_id, owner_type, owner_id);

CREATE TABLE IF NOT EXISTS reminders (
  id               bigserial PRIMARY KEY,
  business_id      bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id          bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title            text NOT NULL,
  notes            text NOT NULL DEFAULT '',
  due_at           timestamptz NOT NULL,
  repeat           text NOT NULL DEFAULT 'none' CHECK (repeat IN ('none','daily','weekly','monthly','yearly')),
  party_id         bigint REFERENCES parties(id) ON DELETE SET NULL,
  item_id          bigint REFERENCES items(id) ON DELETE SET NULL,
  amount           numeric(14,2),
  notify_email     boolean NOT NULL DEFAULT true,
  notified_for     timestamptz,
  done_at          timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS reminders_due_idx ON reminders (due_at) WHERE done_at IS NULL;

CREATE TABLE IF NOT EXISTS notifications (
  id          bigserial PRIMARY KEY,
  user_id     bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  business_id bigint REFERENCES businesses(id) ON DELETE CASCADE,
  title       text NOT NULL,
  body        text NOT NULL DEFAULT '',
  link        text NOT NULL DEFAULT '',
  read_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public_links (
  id          bigserial PRIMARY KEY,
  business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  token       text NOT NULL UNIQUE,
  title       text NOT NULL DEFAULT '',
  item_ids    bigint[] NOT NULL DEFAULT '{}',
  show_price  boolean NOT NULL DEFAULT true,
  show_stock  boolean NOT NULL DEFAULT false,
  views       int NOT NULL DEFAULT 0,
  created_by  bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  revoked_at  timestamptz
);

CREATE TABLE IF NOT EXISTS activity_log (
  id          bigserial PRIMARY KEY,
  business_id bigint REFERENCES businesses(id) ON DELETE CASCADE,
  user_id     bigint REFERENCES users(id) ON DELETE SET NULL,
  action      text NOT NULL,
  target      text NOT NULL DEFAULT '',
  detail      text NOT NULL DEFAULT '',
  ip          text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS activity_biz_idx ON activity_log (business_id, created_at DESC);

CREATE TABLE IF NOT EXISTS backups (
  id          bigserial PRIMARY KEY,
  business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  kind        text NOT NULL DEFAULT 'manual',
  name        text NOT NULL,
  path        text NOT NULL,
  size        bigint NOT NULL DEFAULT 0,
  created_by  bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
