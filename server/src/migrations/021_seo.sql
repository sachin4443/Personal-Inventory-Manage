-- SEO: a record of URL / title changes on products (to find and undo a change that hurt search visibility),
-- the backlink outreach list, and the educational articles (Learn). New tables only; nothing existing changes.
CREATE TABLE IF NOT EXISTS seo_changes (
  id bigserial PRIMARY KEY,
  business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  item_id bigint NOT NULL,
  field text NOT NULL,
  old_value text NOT NULL DEFAULT '',
  new_value text NOT NULL DEFAULT '',
  user_id bigint,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS seo_changes_time_idx ON seo_changes (created_at DESC);

CREATE TABLE IF NOT EXISTS seo_outreach (
  id bigserial PRIMARY KEY,
  site text NOT NULL,
  page_url text NOT NULL DEFAULT '',
  kind text NOT NULL DEFAULT 'resource',
  contact text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'idea',
  target_page text NOT NULL DEFAULT '',
  link_url text NOT NULL DEFAULT '',
  anchor text NOT NULL DEFAULT '',
  contacted_on date,
  follow_up_on date,
  won_on date,
  lost_on date,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS articles (
  id bigserial PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  author text NOT NULL DEFAULT '',
  sources text NOT NULL DEFAULT '',
  published boolean NOT NULL DEFAULT false,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
