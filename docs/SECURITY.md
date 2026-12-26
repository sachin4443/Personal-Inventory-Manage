# 369numis – VAPT remediation (OWASP ZAP 2.17.1 report, 23 Dec 2026: 0 High, 4 Medium, 2 Low)

What each finding was, what was changed, and how it is checked. `server/test/security.test.js` checks every
header below on pages, API answers, error pages, files and the HTTP→HTTPS redirect, so a later change cannot
quietly remove them.

| # | Finding | Cause | Fix |
|---|---------|-------|-----|
| 1 | Content Security Policy (CSP) header not set | The app always sent a CSP, but responses made by **IIS itself** (its HTTP→HTTPS redirect) had none; the policy also allowed `'unsafe-inline'` styles | IIS now passes plain-HTTP requests to the app, which answers with the redirect **with** all headers. CSP no longer allows `'unsafe-inline'` anywhere: `default-src 'self'`, `script-src 'self'`, `style-src 'self'`, `object-src 'none'`, `frame-ancestors 'self'`, `form-action 'self'`, `base-uri 'self'`, `upgrade-insecure-requests` |
| 2 | HTTPS-related (HSTS / mixed content) | Same IIS redirect without HSTS | HSTS `max-age=31536000; includeSubDomains` on every HTTPS answer; HTTP → HTTPS with a 301 from the app; `upgrade-insecure-requests` |
| 3 | Missing anti-clickjacking header | IIS redirect | `X-Frame-Options: SAMEORIGIN` + CSP `frame-ancestors 'self'` on every answer |
| 4 | Sub Resource Integrity attribute missing | Script / style tags had no `integrity` | The build adds `integrity="sha384-…"` (and `crossorigin`) to every script and stylesheet in the page, also `theme-boot.js`. The browser refuses a changed file |
| 5 | Server leaks version information (Low) | IIS sends `Server: Microsoft-IIS/10.0`, ASP.NET / ARR send `X-Powered-By` | `web.config`: `removeServerHeader="true"` (IIS 10, Windows Server 2016 or later), `X-Powered-By` removed; ARR's `X-Powered-By: ARR/3.0` turned off; the app sends neither |
| 6 | X-Content-Type-Options header missing (Low) | IIS redirect | `X-Content-Type-Options: nosniff` on every answer |

Also sent: `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (camera only for the site, no microphone / location / payment), `Cross-Origin-Opener-Policy` and `Cross-Origin-Resource-Policy: same-origin`.

Already in place (unchanged): session cookie `HttpOnly; Secure; SameSite=Lax`; every changing API call needs the `X-SH` header (CSRF);
parameterised SQL everywhere; input checks on the server; rate limits on sign-in, codes, shop pages and the new contact form;
role checks (owner / manager / staff / viewer, site admin) on every route and per-business data access; secrets (SMTP password, AI keys, Facebook token) stored encrypted.
`npm audit`: 0 known vulnerabilities in the server packages.

## After installing the update

1. Run `install-server.bat` (it rewrites `web.config` and turns off the ARR header).
2. Scan again with OWASP ZAP against `https://369numis.shop` and `http://369numis.shop`.
3. If IIS is older than version 10 / Windows Server 2016, the `Server` header can only be removed with UrlScan or a newer Windows; everything else works on any version.

## Fix after the first deployment (white page with only the logo)

`git pull` on Windows changed the line endings of the built website files (LF → CRLF). Their SRI hashes, made at
build time, then no longer matched, so the browser refused every script and stylesheet and only the logo of the
loading screen showed. Now the server writes the hashes from the files exactly as they are on the server (kept until
a file changes), and `.gitattributes` tells git not to change `server/public` and the APK. `security.test.js` checks this.

## Roles and "confirm it's you" (Phase 1, Dec 2026)

- Business roles: owner, manager, staff, viewer, plus scanner, catalog editor, sales and accountant. The table is in
  `web/src/lib/roles.js` (server copy `server/src/lib/roles.js`). Every API call is checked by role and API area on the
  server; a role without an entry for an area is refused. The web app only hides what the server would refuse.
- Roles that may not see cost prices (Scanner) get answers without cost or margin fields, and cannot change cost prices.
- Sensitive actions answer `403 STEP_UP` unless the session signed in, or confirmed it is the user, within the last
  10 minutes (Admin → Sign-in rules): team roles and invites, restore and clear data, deleting many products,
  withdrawing an invoice, and the admin's AI keys, AI budget, users, email and sign-in settings. Confirmation by the
  phone's fingerprint key, a passkey, or an email code tied to that one session.

## Sign-in and account security round (Dec 2026)

Everything below was tested on the local test database only (`server/test/authsec.test.js`, `server/test/idor.test.js`),
never against the live site. Email sending, SPF / DKIM / DMARC and moving off Gmail are **pending your email service**.

### How sign-in works now

| Who | First sign-in on a device | Next time on the same device |
|---|---|---|
| Shop customer | **Passkey / fingerprint** (shown first), or a 6-digit email code | Passkey / fingerprint, or the PIN |
| Admin and sellers (anyone with a business) | Passkey / fingerprint, **or** email code **plus a second step** (passkey, fingerprint or PIN) | Passkey / fingerprint, or the PIN |

- **PIN = unlock only.** It works only on a browser or phone where the account already signed in with a passkey,
  fingerprint or email code (an HttpOnly, SameSite=Strict cookie `sh_td`, sent only to `/api/auth`). On a new device the
  PIN is refused (403) and the screen offers the passkey or email code. PINs are stored as scrypt hashes with a
  per-user salt and compared in constant time; never on the device.
- **Second step:** an admin or seller who signs in with only an email code gets a session that can reach nothing but
  "who am I", sign-out and the second step, until the passkey, fingerprint or PIN is given. Then the session gets a new
  token. Anyone who has none set up yet sees a reminder bar to add one (they are not locked out).
  Admin → Sign-in rules → "Second step for admins and sellers" turns it off.
- **New shop customers** confirm their email with a code before the account exists (Admin → Sign-in rules →
  "New shop customers confirm their email"). Shop customers who signed up earlier without a code are marked unconfirmed; their first email-code
  sign-in confirms them.

### Before → after

| Item | Before | After |
|---|---|---|
| 1 Login | Email code, PIN from any device, passkey | **Passkey first** on the screen; PIN only on a trusted device; second step for admin / sellers |
| 2 Email code | 10 minutes, 5 tries | **5 minutes** (3–10), single use (also when two requests race), the 5th wrong try ends it, a new code ends the old one, 10 a day per email, 1 a minute; never in an answer or a log (test checks both) |
| 3 Rate limits | Per network only on most sign-in calls; PIN locked 15 min after 5 wrong | Per network **and per email / account** on code send + check, PIN, passkey; PIN lock **doubles each time** (15 → 30 → 60 min … 24 h), reset by a right PIN; 20 failures from one network in 15 min → a notification to the site admins (one an hour) |
| Bot check | Sign-up limit per network | + hidden honeypot field, throw-away inbox list, optional **Cloudflare Turnstile** (off until you add keys) |
| 4 IDOR | Ownership already in every query | **Proved by tests**: another customer or another shop's owner gets 401 / 403 / 404 for orders, invoices, addresses, products, photos, stock, admin; records unchanged. Fixed: deleting another shop's product now answers 404 instead of "0 deleted"; profile photos only for yourself, people in your business and the admin |
| 5 Sessions | HttpOnly, SameSite=Lax, Secure on HTTPS, new token per sign-in, sign out others | + new token after the second step and every "confirm it's you"; **all other sessions end** when the PIN is set / changed / removed, a passkey or fingerprint is added or removed; "Sign out other devices" also forgets their trusted-device cookie |
| 6 Admin / sellers | Step-up for sensitive actions, roles, activity log | + second step at sign-in (above); unknown `/api/admin/*` addresses look the same as real ones (401 / 403 before any route) |
| 7 Registration | Business sign-up with email code; shop sign-up without | Both confirm the email with a code; throw-away inboxes refused; honeypot; 10 sign-ups per network an hour |
| 8 Uploads | Type checked by the file's first bytes, size limits, random names, no SVG | + **GPS / EXIF / XMP / comments removed without re-encoding** (the photo data stays byte for byte, the colour profile and the orientation are kept; the "original" photo keeps its pixels exactly); profile photos are made again from their pixels (512 × 512 JPEG) |
| 9 Errors / exposure | Generic 500 messages | + passkey library errors no longer shown; `/api/health` no longer shows the version |
| 10 Headers / ops | CSP, HSTS, nosniff, frame and referrer rules, HTTP → HTTPS | + `/.well-known/security.txt`; GitHub check `Security checks` (npm audit of server and web, secret scan) and weekly Dependabot; **web router upgraded to 7.18.8** (2 known issues, 1 high, fixed); backup copies that leave the server (Admin → Backups → copy folder) are **encrypted** (AES-256-GCM, key from `SECRET_KEY`) — restore one with `node src/cli.js decrypt-backup <folder>` |

Also found and fixed while testing:
- The router upgrade (6 → 7, needed for the security fixes; no patched 6.x exists) changed how pages switch: the old page
  stayed on screen without a spinner until the next one had loaded. Switched back to the old behaviour
  (`useTransitions={false}`), so a tap changes the page at once; browser tests cover it.
- A scanner saw an empty "Cost" column in the desktop product table (the server never sent the cost); the column is now
  hidden for roles that may not see cost.

### Things only you can do

1. **TLS (measured 26 Dec 2026, SSL Labs, not published): grade B.** Good: Let's Encrypt certificate, HSTS one
   year, no Heartbleed. Bad: TLS 1.0 and 1.1 still accepted, no TLS 1.3, weak ciphers offered (RC4, 3DES, RSA key
   exchange). These are Windows settings, not the app. **Fix:** run `harden-tls.bat` once on the server (right-click →
   Run as administrator; `harden-tls.bat -WhatIf` first shows the plan). It saves the current settings to
   `C:\SeetaramHisab\data\backups\schannel-<date>.reg`, turns off SSL 2/3, TLS 1.0/1.1 and RC4/DES/3DES/NULL for
   incoming connections, turns on TLS 1.3 on Windows Server 2022+, and keeps only forward-secret ciphers. Then
   **restart the server** and test again (grade A expected). It affects every site on that server and very old
   devices (Android 4.3 and older); undo with `harden-tls.bat -Undo <that .reg file>`. The installer reminds you
   while TLS 1.0 is still on. Not run on a real Windows server from here (syntax checked only).
2. **Keep `C:\SeetaramHisab\config.env` safe** (a copy offline): its `SECRET_KEY` opens the encrypted backup copies and
   the saved keys. Without it those copies cannot be read.
3. **Backups off the server:** Admin → Backups → set a copy folder on another disk or a synced cloud folder. Run
   "Restore test" once a month (it is also automatic) and check the result.
4. **Disk encryption:** turn on BitLocker for the server's data disk (the local backups are not encrypted).
5. **Optional Cloudflare (free plan):** put the domain behind Cloudflare for DDoS and bot protection and edge rate
   limits; then you can also use Turnstile (Admin → Sign-in rules → "I am human" check, paste the two keys).
6. **Admins and sellers:** each should add a passkey or PIN (More → Sign-in & security) — the app reminds them.
7. **GitHub:** the `Security checks` workflow runs on every push; if it turns red, update the package it names.

### Re-audit (26 Dec 2026): website, server and Android app

Checked from outside (read-only requests to 369numis.shop, no attacks), in the code, and in the packages.

| Area | Result |
|---|---|
| Security headers (live) | Good: strict Content-Security-Policy, HSTS 1 year, nosniff, frame protection, referrer and permissions policy. |
| Secret files (live) | Good: `config.env`, `.env`, `.git`, `data/`, backups, `package.json`, `node_modules` all answer 404. Admin and stock APIs answer 401 without sign-in. |
| Public settings (live) | Good: no keys, passwords or private emails in `/api/settings/public` or the page. |
| HTTP → HTTPS (live) | Good: 301 to https. `www.369numis.shop` has no certificate (not a risk; visitors typing www just fail). |
| TLS (live) | **Grade B** – old TLS 1.0/1.1 and weak ciphers. Fix ready: `harden-tls.bat` (needs you on the server). |
| Account hints at sign-in (live) | **Still on the live site** until the 26 Dec update is deployed (fixed in code). |
| SQL injection (code) | Good: every query uses parameters; the few built-in SQL pieces come from fixed lists, never from what a visitor types. |
| XSS (code) | Good: no raw HTML in the web app; server pages escape text; links typed by the admin must start with `https://` or `/`. |
| File paths (code) | Good: files are found through the database or a fixed list, never from a typed path. |
| Cookies and cross-site requests (code) | Good: HttpOnly, Secure, SameSite on every cookie, and every change needs the app's own `X-SH` header. |
| Server-side requests (code) | Good: the server only calls fixed addresses (AI services, Facebook, Cloudflare check). |
| **AI budget (code)** | **Fixed now:** a visitor could open chat after chat and spend the month's AI budget. Now 30 AI answers an hour per visitor, then the built-in answers (test: `assistant.test.js`). |
| Packages | Server: 0 known problems. Web: the build tool had warnings for its *developer preview server* only (never runs on the live site); moved to vite 6.4.6, now 0. |
| Android app | Good: HTTPS only, no user-installed certificates trusted, certificate errors never ignored, not debuggable, no backups of app data, only this site may talk to the phone features, other links open outside the app. |
| **Android signing key** | **Risk:** the APK is signed with a *debug* key (public password `android`) that lives in the build container. If it is lost, phones cannot update without uninstalling; if someone else gets it, they could sign a fake update. Fix: make your own release key on your PC (see ANDROID.md) – phones reinstall the app once. |

### Closure round (26 Dec 2026)

- Browser test `test/e2e/signin.js` now passes: passkey first, no PIN pad on a new device, admin email code → PIN
  second step (business closed until then, wrong PIN refused), a trusted device shows "Welcome back" with the PIN pad
  after sign-out (wrong PIN refused, right PIN opens), "Use another account" goes back to the email box, and the
  sign-up bot trap cannot be seen or reached with Tab.
- The "×" on the admin's second-step reminder was unreadable in the Luxury Black look on computers (contrast 1:1):
  fixed colours now; the themes check passes (142 pages).
- Account enumeration closed at sign-in (see below), SSL Labs measured, `harden-tls.bat` added.

### Remaining risks (honest list)

- **Fixed (26 Dec):** sign-in no longer tells a stranger whether an email or username has an account. An unknown
  email gets the same answer as a real one ("If an account exists… we've emailed it a 6-digit code"); a code is stored
  but never mailed, so the wrong-code answers match too. A username never gets the account's email back. The PIN
  refusal is the same for everyone, and passkey sign-in no longer lists an account's passkeys (the phone or browser
  offers its own). Test: `authsec.test.js` → "sign-in never tells a stranger…".
- **Still possible (accepted):** *sign-up* says "This email is already registered" (hiding it needs a different
  sign-up flow); the email step takes slightly longer for a real account (mail is sent) than for an unknown one; a
  second request for the same account within 60 s gets "please wait". All are rate-limited.
- Rate limits are kept in the server's memory: a restart clears them (lockouts in the database stay).
- Passkey registration and the Android fingerprint flow were tested only through the server API, not on a real phone.
- Email codes still go through Gmail SMTP until you have an email service (pending).
