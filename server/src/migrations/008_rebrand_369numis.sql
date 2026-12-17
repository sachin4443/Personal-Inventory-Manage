-- The app is now 369numis (369numis.shop): new name, tagline, logo and colours.
-- A name the admin chose themselves is kept; the old built-in name is replaced.
UPDATE app_settings
   SET value = value || jsonb_build_object('appName', '369numis', 'shortName', '369numis', 'tagline', 'Keep yesterday alive'),
       updated_at = now()
 WHERE key = 'branding' AND COALESCE(value->>'appName', 'Seetaram Hisab') IN ('Seetaram Hisab', 'Seetaram', 'Hisab', 'Sitaram Hisab');

-- use the new built-in logo (an earlier uploaded logo is replaced); a new version number refreshes cached icons
UPDATE app_settings
   SET value = value || jsonb_build_object('customLogo', false, 'logoVersion', COALESCE((value->>'logoVersion')::int, 0) + 1),
       updated_at = now()
 WHERE key = 'branding';

-- the logo's colours: purple with an orange highlight (corner roundness and light / dark mode are kept)
UPDATE app_settings
   SET value = value || jsonb_build_object('preset', '369numis', 'primary', '#3B1F9E', 'accent', '#F77B07'),
       updated_at = now()
 WHERE key = 'theme';
