# 369numis – speed report

How the website and the Android app were measured, what was slow and why, what was changed,
how to check it again, and how to undo it.

## 1. How it was measured

`server/test/perf/bench.js` builds a test shop (its own test database, never the live one) with
**3,000 products** and **40 camera photos of 3.6 MB each** (a phone photo of a banknote, 4000×3000),
then opens the pages in Chromium the way a **mid-range phone on 4G** sees them
(9 Mbit/s, 150 ms latency, CPU 4× slower than a laptop, 390×844 screen at 3× pixels).

```bash
cd server
DB_PASSWORD=<local postgres password> ITEMS=3000 node test/perf/bench.js
```

The same script was run on the code before and after the change.

## 2. What was slow, and why

| # | Problem | Root cause |
|---|---------|------------|
| 1 | Product page took **7.2 s** before the photo appeared, and downloaded **8.2 MB** | The slider showed the photo **as uploaded** (the phone's 3.6 MB original) for both front and back. Since photos are now saved exactly as the camera took them, every new product made the product pages heavier – this is the "getting slower over time". |
| 2 | Every page downloaded the logo twice (**2 × 403 KB**) | The start-up screen used the full-size `logo.png` (once from the HTML, once more from the app with a different address). |
| 3 | **197 KB** (gzip; 688 KB unpacked) of JavaScript before anything showed | One single script contained every page, including the admin panel, AI agent, bills, reports – also for shoppers who only see the shop. |
| 4 | Home page products waited for the sign-in check | The product list was requested only after `/api/settings/public` and `/api/auth/me` had answered (one extra round trip on 4G). |
| 5 | No early warning | Nothing recorded slow requests or slow database queries; slowness was noticed only by customers. |
| 6 | 3 known security advisories in server packages | `unzipper` and `uuid`, pulled in by `exceljs` (Excel import). |

What was **not** a problem (measured, nothing changed):

- **Database and API**: with 3,000 products the home page list (`/api/market`) answers in ~45 ms, one
  product in ~3 ms, items search in ~10 ms, dashboard in ~8 ms. Existing indexes cover the queries;
  no new indexes or schema changes were needed.
- Responses are already gzip-compressed; hashed scripts/styles are cached for a year; fonts are local.
- Layout shift (CLS) is already near 0.

## 3. Results (phone on 4G, 3,000 products)

| Page | Before | After |
|------|--------|-------|
| Product page – largest photo shown (LCP) | 7.2 s | **1.6 s** |
| Product page – downloaded | 8,186 KB | **1,073 KB** |
| Home page – LCP | 2.1 s | **0.5 s** |
| Home page – downloaded | 1,374 KB | **849 KB** |
| Owner dashboard – downloaded | 1,208 KB | **384 KB** |
| Owner items list – downloaded | 1,238 KB | **410 KB** |
| JavaScript on the shop pages (gzip) | 197 KB | **126 KB** |

Numbers are from the test setup above, not from the live server; real phones and networks differ.

## 4. What was changed

**Photos (biggest win)**
- The server makes screen-size copies of each product photo on first request
  (WebP, 480 / 720 / 1080 / 1600 px, quality 84–90, colour profile kept; JPEG for old browsers) and keeps them in `data/cache/img`.
- Product cards use a `srcset`, so the phone picks the size its screen needs; the product page uses the 1080/1600 copy.
- **Zoom** first shows the 1600 copy, then loads the **photo as uploaded** for full detail ("Loading full detail…").
- The uploaded photo is **never changed or overwritten**; `?full=1` still serves it byte for byte (checked by `test/images.test.js`).
- Copies are deleted together with the photo.
- Uses the `sharp` package (optional). If it cannot be installed, the site serves the photos as before.

**Scripts**
- Back-office pages (dashboard, items, bills, khata, reports, admin, AI agent, orders, settings…) load only when opened.
- If a page part is missing after an update, the page reloads once with the new version.

**Start-up**
- The start-up logo is the 192 px icon (32 KB), loaded once.
- For shoppers, the product list starts loading together with the sign-in check.

**Monitoring (no paid services)**
- Every request and every database query is timed (route and time only – no values, no user data).
- Requests over 2 s and queries over 0.5 s are written to `data/logs/server.log` (`[slow]`, `[slow-db]`).
- **Admin → System → Speed**: typical and slowest-5% time per page/data call, slow queries, database connections, disk free, memory, CPU load.
- Every 5 minutes the server checks for: slow responses, many server errors, disk under 10 % free, high memory, requests waiting for the database.
  Site admins get an email (at most once every 6 hours per problem; needs Admin → Email set up).

**Security**
- Package advisories fixed by pinning `unzipper` 0.12.5 and `uuid` 11.1.1 for `exceljs` (`npm audit`: 0 vulnerabilities). Excel import/export still works (tests).
- Already in place and unchanged: HTTPS + HSTS, Content-Security-Policy, HttpOnly/SameSite/Secure session cookie,
  CSRF header check, parameterised SQL, input validation, login and API rate limits.

**Android app**
- No new APK needed: the app shows the website, so it gets all of the above. Its start-up screen hides as soon as the page is ready, which is now sooner.

## 5. Not changed (on purpose) – next steps if the catalogue grows

- **Home page product list**: still sent in one response (3,000 products ≈ 54 KB compressed, ~45 ms) so search and filters work instantly on the phone.
  It is capped at the newest 3,000 products. Past a few thousand products, move search/filter/paging to the server.
- **Owner items list** sends all items (3,000 ≈ 64 KB compressed). Fine today; page it on the server past ~10,000 items.
- **CDN**: not added (a paid/extra service). Photos and scripts already have long cache times, so a CDN can be put in front later without code changes.
- **Stock and prices are never cached**: all `/api/` answers are `no-store`, so a sold-out product never shows as available.

## 6. How to undo

Everything is in one commit on branch `claude/sleepy-cray-ht1ie1`.

1. `git revert <commit>` (or check out the previous commit), then run `install-server.bat` again.
2. No database change was made, so nothing to restore there.
3. `data/cache/img` holds only copies and can be deleted at any time; it is rebuilt on demand.

## Round 2 (December 2026): loading, LCP and caching

### How it was measured

`server/test/e2e/perf.js` (test database, 16 products with real-size photos, all photo sizes made first like on a live
shop after its first visitor). Chromium with Chrome DevTools throttling, not Lighthouse:
- **phone**: 412×823 at 2× pixels, 150 ms latency, 1.6 Mbit/s, CPU 4× slower;
- **computer**: 1366×900, 40 ms latency, 10 Mbit/s.

```bash
cd server
DB_PASSWORD=<local postgres password> N=16 OUT=/tmp/perf.json node test/e2e/perf.js
```

"Photo" = the moment the first large product or banner picture (at least 200×200 px on screen) is fully shown.
TTFB here is from a local server; on the live site it is about 1.1–1.3 s (see "Manual steps").

### Before → after (phone, throttled)

| Page | FCP | LCP | Photo shown | CLS | Downloaded |
|---|---|---|---|---|---|
| Home | 1.70 → 1.82 s | 3.60 → **3.26 s** | 3.24 s | 0 → 0 | 593 → **448 KB** |
| Collection (deal page) | 1.57 → 1.83 s | 3.68 → **1.83 s** | – | 0 → 0 | 642 → **447 KB** |
| Search | 1.72 → 1.84 s | 1.72 → 1.84 s | – | 0 → 0 | 842 → **562 KB** |
| Product | 2.12 → 2.25 s | 4.45 → **2.25 s** | 4.38 s | 0 → 0 | see note |
| Cart | 1.54 → 1.65 s | 1.54 → 1.65 s | – | 0.03 → 0.03 | 539 → **375 KB** |
| Account | 1.54 → 1.65 s | 1.54 → 1.65 s | – | 0.03 → 0.03 | 532 → **458 KB** |

Computer: every page has LCP under 0.7 s and the first photo under 0.75 s; CLS 0–0.01.
Long session (the home page left open for an hour of rotating tiles, then 10 page changes): heap 3 → 3.3 → 4.4 MB,
DOM nodes and listeners unchanged, no growing timers – no leak.

Honest notes:
- **FCP is 0.1–0.26 s later on the slow phone**: the two fonts are now preloaded, so the first paint already uses the
  final fonts (no font swap) but the stylesheet shares the slow line with them. On the computer the difference is
  10–20 ms.
- **Product page**: the photo now shows at 4.4 s on the slow phone (it was not measured before; the old run credited
  the page to the logo). On phones the large zoom copy is now loaded only for the photo on screen, after it shows.
- Home LCP is the banner picture (24 KB AVIF): 3.26 s on this 1.6 Mbit/s profile; on ordinary 4G it is well under 2.5 s.

### What changed (no feature, layout, copy, theme, language or animation changed)

1. **Fonts**: one variable Inter file (all weights, 48 KB) in place of several; Devanagari only for Hindi pages; the two
   above-the-fold fonts preloaded; `font-display: swap`.
2. **Less JavaScript up front**: 593.8 → 487 KB raw (193 → 161 KB gzip). The 644-entry Hindi/Hinglish dictionary
   loads only in those languages; cart, orders and the festival pop-up are separate files.
3. **Data in parallel with the code**: the page asks for the catalogue, the shop and the sign-in state in its HTML
   (`<link rel=preload as=fetch>`), so they arrive while the script downloads; product pages preload their product.
4. **Product page**: the server-rendered first photo is the same file (same sizes) the app shows, so it downloads once
   and appears before the app starts; the second only when scrolled to; a direct product link no longer draws the
   hidden home page behind it; zoom copies wait until the photo is shown (phones: only the shown photo).
5. **Images**: the first tile picture has high priority; everything below the fold is lazy with sizes set.
6. **Caching**: `/assets` immutable for a year (unchanged); public shop data (`/api/market`, shop, product, settings,
   learn) `private, no-cache` with ETag, so a repeat visit gets a tiny 304; everything with personal data `no-store`.
7. **Compression**: every text answer – pages, CSS/JS and API JSON – Brotli (gzip fallback) with
   `Vary: Accept-Encoding`; photos and answers under 1 KB are sent as they are (`server/test/compression.test.js`).
8. **Android app**: a WebView, so it gets all of the above; it already uses the HTTP cache (`LOAD_DEFAULT`) and the
   launch screen closes as soon as the page is ready.

### Manual steps only you can do (needed for TTFB < 0.6 s on the live site)

1. **CDN (e.g. Cloudflare, free plan)**: point the domain's DNS at Cloudflare (orange cloud on), SSL mode "Full (strict)",
   Brotli and HTTP/3 on. Add a Cache Rule: cache `/assets/*`, `/img/*`, `/brand/*`, `/api/shop/*/photo/*` ("respect
   origin" headers). Do **not** cache `/api/*` otherwise or HTML: they carry prices and stock and the server already
   answers 304s for them.
2. **TLS 1.3** on the server: run `harden-tls.bat` (see SECURITY.md); it removes a round trip from every new visit.
3. Re-measure on the live site with PageSpeed Insights after both.

Not tested: a real phone, Safari/Firefox, Lighthouse itself, the live server.
