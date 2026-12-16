-- AI Agent: social media posts (Facebook page + Instagram business account), scheduled with approval.
CREATE TABLE IF NOT EXISTS social_accounts (
  business_id     bigint PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
  fb_page_id      text,
  fb_page_name    text,
  page_token_enc  text,
  ig_user_id      text,
  ig_username     text,
  pages           jsonb NOT NULL DEFAULT '[]',  -- pages offered after "Connect with Facebook" (tokens encrypted)
  connected_by    bigint REFERENCES users(id) ON DELETE SET NULL,
  connected_at    timestamptz,
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS social_posts (
  id               bigserial PRIMARY KEY,
  business_id      bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  item_ids         bigint[] NOT NULL DEFAULT '{}',
  headline         text NOT NULL DEFAULT '',
  caption          text NOT NULL DEFAULT '',
  design           jsonb NOT NULL DEFAULT '{}',
  image_path       text,
  platforms        text[] NOT NULL DEFAULT '{facebook,instagram}',
  scheduled_at     timestamptz,
  -- draft | scheduled (waits for approval) | approved | publishing | published | partly | failed | missed | cancelled
  status           text NOT NULL DEFAULT 'draft',
  approval_token   text,
  approval_sent_at timestamptz,
  approved_at      timestamptz,
  approved_by      bigint REFERENCES users(id) ON DELETE SET NULL,
  published_at     timestamptz,
  fb_post_id       text,
  ig_media_id      text,
  error            text,
  created_by       bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS social_posts_due_idx ON social_posts(status, scheduled_at);
CREATE INDEX IF NOT EXISTS social_posts_biz_idx ON social_posts(business_id, scheduled_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS social_posts_token_idx ON social_posts(approval_token) WHERE approval_token IS NOT NULL;
