-- length of the PIN (new PINs are 6 digits); lets the app ask people with an old 4/5-digit PIN for a new one
ALTER TABLE users ADD COLUMN IF NOT EXISTS pin_len smallint;
