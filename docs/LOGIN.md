# Sign-in screens (369numis Luxury Editorial) and Google sign-in

## What the sign-in looks like
- Every sign-in screen uses the **official 369numis coin logo**: sign in, email code, PIN Vault, forgot PIN, create account and dealer & consignor. The same file is used in the shop header, on the app's launch screen and in the chat. The PIN Vault used to show the last person's profile photo, or a smiley if they had none. It now always shows the logo.
- The screens use the **look the shopper picked** on the site (Pearl White, Royal Green or Luxury Black). Nothing is set separately for the login. The wallpaper and the glass strength still come from Admin → Sign-in screen.
- **Order of the options:** passkey (website) or fingerprint (app), then **Continue with Google** (if turned on), then "or use an email code" with the **Email OTP | PIN** choice. After that come Forgot PIN?, Create account, Keep me signed in (with what it means), Back to shop and Dealer & Consignor Login.
- **PIN Vault:** "Welcome back, Name", the email with most letters hidden, 6 gold dots, round keys and the fingerprint key (where set up). It signs in on its own after the 6th digit. "Forgot PIN? Use Email OTP" and "Use another account" are below the keys.
- **Desktop (1024 px and wider):** the brand is on the left and the sign-in card on the right. The PIN Vault has a larger card and larger keys.
- **Glass look:** every sign-in and sign-up screen (sign in, email code, PIN Vault, forgot PIN, create account, dealer & consignor, the fingerprint / passkey screen and the second step) has a clear frosted glass card. Under it is a blurred **photo of real old banknotes with gold and silver coins** (`web/public/img/login-photo-m.webp` for phones, `login-photo-d.webp` for desktop, about 20 KB each), with a light tint in the theme colour. If the admin uploads their own wallpaper in Admin → Sign-in screen, that one is used instead.
- **Languages:** the main words are in English, Hindi and Hinglish (files `web/src/pages/Login.jsx`, `web/src/login-lux.css` and `web/src/lib/i18n-dict.js`).

## Google sign-in: how to turn it on (free)
The "Continue with Google" button appears on the sign-in screen (customers and dealers) and the create-account screen **only after** the steps below are done; until then it is hidden, so nobody sees a button that cannot work.
1. Go to Google Cloud Console → APIs & Services → **OAuth consent screen**: app name 369numis, your support email. Keep only the scopes **openid, email and profile**.
2. Go to Credentials → **Create credentials → OAuth client ID** → type **Web application**.
   - Authorised redirect URI: `https://369numis.shop/api/auth/google/callback`
3. Copy the **Client ID** and the **Client secret**.
4. Go to Admin → Sign-in & security → **Continue with Google**: paste both, switch it on, and press Save. The secret is stored encrypted and is never sent back to the browser.

## How it works (security)
- It is the standard Google **authorization code flow with PKCE**, done on the server. The ID token is checked on the server: Google's signature (RS256 against Google's published keys), issuer, audience (your client ID), expiry and a one-time nonce. A one-time state stops forged return trips.
- **One account per person.** The account is first looked up by its Google id. If none is found, it is matched by the **same verified email**, and the Google account is linked to the existing account; no second account is made. If Google has not verified the email, or the email is already linked to a different Google account, the person is asked to use an email code instead.
- A new person gets a normal shop (customer) account, if new accounts are open.
- After Google, a one-time ticket that lasts 2 minutes signs the person in. It works **only in the same browser or app that started** (a short cookie). So a ticket in a link cannot sign someone else in.
- The session is the same as for every other sign-in: the same cookie settings, Keep me signed in, sign-out and "sign out all devices". Admins and sellers who have a PIN, passkey or fingerprint set up still get the second step, as after an email code.
- **App:** Google does not allow its sign-in inside app web views. So Google's page opens in the phone's browser, and when it is done a button **"Open the 369numis app"** brings the ticket back to the app (`numis369://login`). This needs **APK 3.5.2**.
- Only email, name and the Google id are stored. Nothing is sent to Google except the sign-in itself.

## Tests
- `server/test/google.test.js`: a fake Google server signs real tokens. It covers: off by default and the secret never shown; PKCE and scopes; a new account; linking by verified email with no duplicate; a ticket that is single-use and tied to its browser; and refusal of an unverified email, a bad signature, the wrong audience, issuer or nonce, an expired token, reused state, a conflicting Google account and closed registration.
- `server/test/e2e/loginlux.js` (browser) covers:
  - 3 looks × 360/412/1440 px: logo, colours, contrast, the white Google button, no sideways scroll, and the desktop two columns.
  - The PIN Vault on phone, short phone and desktop: logo and no photo, hidden email, round keys, larger on desktop.
  - The Google error note, and a full Google sign-in.
- `android/app/src/test/.../UrlPolicyTest.kt` checks that only a well-formed ticket link from Google opens the login.

## Not tested
- A real Google account, and the real Google consent screen.
- A real phone going from the browser back to the app.
- The Windows server.

## Form placeholders and the home-page Sign up
- Every field that asks for someone's own details uses a generic, translated prompt from `web/src/lib/placeholders.js`: "Enter your name", "Enter your email (e.g. you@example.com)", "Enter your mobile number", "Enter 6-digit PIN code", "Enter your address" (sign-in, sign-up, checkout, address book, profile, become a seller, contact form). Never a realistic sample person. Each field keeps its own label. `server/test/placeholders.test.js` fails if a realistic sample comes back.
- The header (top right) carries the account controls on every screen, web and app: signed out, a Login icon and a gold Sign up icon (opens the sign-up form straight away, `/login?signup=1`); signed in, Account (or Dashboard for sellers) and Logout, which asks before signing out. Sign up appears once per screen, so the phone bottom menu's last slot is Menu. Tested by `server/test/e2e/signupbar.js`.

## One screen, no scrolling
- Sign-in and create-account share one layout: header, glass card, then one bottom bar ("Back to shop" · "New here? Create Account" or "Already have an account? Login") and the Dealer & Consignor button.
- Sign-in, create-account and the PIN screen fit the window without scrolling on desktop (1366×768, 1280×720), and on phones in the app (412×800, 390×844, 375×667, 360×720). Short screens use tighter spacing, a smaller logo and smaller PIN keys; the desktop PIN keys grow with the window height (up to 80px).
- After logout, the PIN screen shows "Back to shop" and "Use another account" as two equal buttons whose text stays on one line.
- Tested by `server/test/e2e/loginfit.js` (fails on any scroll, or on cut or wrapped button text).
