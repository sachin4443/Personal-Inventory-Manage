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
