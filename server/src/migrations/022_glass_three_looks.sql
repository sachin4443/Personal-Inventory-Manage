-- The site's look is now 369Numis Glass: every visitor picks Pearl White (first visit), Royal Green or Luxury Black
-- from the three circles at the top right. Only the look changes (no data); Admin → Theme / Home page can switch back.
INSERT INTO app_settings(key, value, updated_at)
VALUES ('theme', '{"preset": "numis-glass", "primary": "#0E4A38", "accent": "#C9A55C", "glass": true, "defaultMode": "light", "defaultLook": "pearl"}'::jsonb, now())
ON CONFLICT (key) DO UPDATE SET value = app_settings.value || EXCLUDED.value, updated_at = now();
INSERT INTO app_settings(key, value, updated_at)
VALUES ('site', '{"homeSkin": "glass"}'::jsonb, now())
ON CONFLICT (key) DO UPDATE SET value = app_settings.value || EXCLUDED.value, updated_at = now();
