-- The site's look is now Royal Black & Gold (always dark): theme and home page style.
-- Only the look changes (no data); Admin → Theme / Home page can switch back at any time.
INSERT INTO app_settings(key, value, updated_at)
VALUES ('theme', '{"preset": "numis-royalblack", "primary": "#080808", "accent": "#D4AF62", "glass": false, "defaultMode": "dark"}'::jsonb, now())
ON CONFLICT (key) DO UPDATE SET value = app_settings.value || EXCLUDED.value, updated_at = now();
INSERT INTO app_settings(key, value, updated_at)
VALUES ('site', '{"homeSkin": "royalblack"}'::jsonb, now())
ON CONFLICT (key) DO UPDATE SET value = app_settings.value || EXCLUDED.value, updated_at = now();
