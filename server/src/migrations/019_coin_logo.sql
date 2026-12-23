-- New built-in logo: the navy & gold 369 NUMIS coin. Use it (an earlier uploaded logo is replaced; Admin → Logo can upload another);
-- a new version number makes phones and browsers fetch the new icons instead of the cached ones.
UPDATE app_settings
   SET value = value || jsonb_build_object('customLogo', false, 'logoVersion', COALESCE((value->>'logoVersion')::int, 0) + 1),
       updated_at = now()
 WHERE key = 'branding';
