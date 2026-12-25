-- The official 369numis social links (Facebook, Instagram, YouTube), filled in only where the footer setting has none
-- yet; a link the admin typed is kept. Admin → Home tiles & deals → Footer & contact can change or clear them.
UPDATE app_settings SET value = value
  || CASE WHEN coalesce(value->>'facebook', '') = '' THEN '{"facebook": "https://www.facebook.com/369numis/"}'::jsonb ELSE '{}'::jsonb END
  || CASE WHEN coalesce(value->>'instagram', '') = '' THEN '{"instagram": "https://www.instagram.com/369numis/"}'::jsonb ELSE '{}'::jsonb END
  || CASE WHEN coalesce(value->>'youtube', '') = '' THEN '{"youtube": "https://www.youtube.com/@369numis"}'::jsonb ELSE '{}'::jsonb END,
  updated_at = now()
WHERE key = 'footer';
