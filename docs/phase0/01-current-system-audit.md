# 01 – Current system audit

What is already built (on branch `claude/sleepy-cray-ht1ie1`, live at 369numis.shop), and how each requirement in the
brief maps onto it. Rating: **Have** = works and is tested · **Part** = a base exists, the brief asks for more ·
**New** = nothing yet.

## Platform today

| Area | Today |
|---|---|
| Server | Node.js + Express, PostgreSQL, 24 additive SQL migrations, ~96 automated server tests |
| Web | React + Vite single-page app; public shop, customer portal, back office, admin |
| Android | WebView app 3.2.3 (API 26–36) with a native bridge: camera, fingerprint, file save/share, back button, theme |
| Hosting | The owner's Windows server (IIS reverse proxy, win-acme SSL), installed by `install-server.bat` |
| Sign-in | Email OTP (hashed, 10 min, 5 attempts), username + password, 6-digit PIN on a known device, fingerprint / passkey, session expiry, "keep me signed in" |
| Roles | Per business: owner, manager, staff, viewer (`memberships.role`); site admin (`users.is_admin`); account type business / partner / customer; AI access per user |
| Security | CSP, HSTS, rate limits (`limit()` in `middleware.js`), CSRF guard, audit trail (`activity_log`), secrets in `config.env` only |
| Backups | Nightly per-business backup (data + files), keeps 14, restore from Admin |
| AI | Gemini / OpenAI / Claude behind one switch with automatic fallback between models and keys; per-user AI access; no cost tracking yet |
| Tests | Server unit/API tests, Playwright browser tests (journey at 4 widths × 3 looks, 396-page theme check, accessibility) |

## Requirement by requirement

### Core 1 – AI scan of all products → **Part**

| Brief asks | Today | Gap |
|---|---|---|
| Scan front/back, retake if poor | Smart photo capture: frame, size/blur check, original kept untouched, edited display copy (`files.kind = original`) | Coin edge view; retake reason shown per check |
| Import Excel/CSV, report bad and duplicate rows | Import exists (`services/importer.js`, xlsx/csv), reports bad rows | Duplicate report; check each record against its photos |
| Banknote / coin fields | Item has country, region, denomination, year/series, governor, serial no., fancy type, grade, category/sub-category | Issuing authority, printer, prefix, inset letter, signatory title; coin ruler, mint mark, metal, variety, weight, diameter |
| Suggest grade + defects | AI listing suggests details | Grade per item type with defect list and the "photos can miss…" warning |
| Per field: value, confidence, basis | – | New |
| Old vs proposed side by side, approve each | AI description check: `ai_suggestions` (old/new/reason, approve/reject/undo) for the description | Extend to every field, with confidence + basis |
| Resumable batches over the whole stock | Description check runs over all items | Real batch job that survives restarts, progress, pause/resume, cost cap |
| Keep AI output, staff edits, approved version | Suggestion row keeps old and new | Keep the raw AI output and every version |

### Core 2 – Invoice format → **Part**

| Brief asks | Today | Gap |
|---|---|---|
| Quote, proforma, tax invoice, receipt, refund, credit note | Sales/purchase bills (`txns`), shop-order invoice draft → preview → publish, PDF | Quote, proforma, receipt, credit note, refund documents |
| A4 layout in the brief's order, repeating header, page numbers, totals kept together | One-page style PDF (`services/pdf.js`) | Multi-page layout to the brief, amount in words, place of supply, tax code per line |
| Dated tax rules | GST option per seller (percent, included or not) | Dated tax-rule table; tax code (HSN) per line **[accountant]** |
| Issued invoices locked; corrections by credit note | Published invoice can be withdrawn | Lock after issue; cancel or credit note only |
| Part payments, due dates | `payments` table, `paid` on bills | Due dates, balance per document |
| Accountant approves samples | – | Sample PDFs (see test plan) |

### Core 3 – Smart inventory → **Part**

| Brief asks | Today | Gap |
|---|---|---|
| Item ID per item, QR label | Codes `PREFIX-000001` by category + region template, else `ITM-0001` | Brief's full prefix table, never reuse, QR label PDF |
| Status incoming → sold | Active / in shop / stock count; order statuses | Item life-cycle status |
| Location, consignment owner/terms | Free-text location | Structured location; consignment owner + terms |
| Cost, source, date | Cost price; purchase bills | Source and acquired date on the item |
| Duplicates | Admin data check (missing/doubtful fields) | Note match on country/denomination/series/prefix/serial + image similarity |
| No double sale; reservations expire | Stock decremented on order | Server-side reservation with expiry, row lock |
| QR stock-take, mismatch report | – | New |
| Alerts: low stock, ageing, unlisted | Min stock alert | Ageing, low value, unlisted |

### Core 4 – Lead generation agent → **New**
Base to reuse: AI agent (social posts with approval e-mail), customer accounts, orders, wishlist (browser only today),
`parties` (customers/vendors). Lead records, consent, scoring and outreach approval are new.

### Core 5 – Client chatbot → **New**
Base to reuse: catalog API, live stock, offers, customer orders (`/shop/my/orders`), Help/FAQ pages, AI provider switch.

### Core 6 – APK download page → **Part**
`/app` page with version, install steps and `<a href download>` to `/download/android` (served over HTTPS).
Gaps: reproduce and fix the reported scroll jump. Checked 24 Dec in Chromium with Pixel 7 emulation, normal and
slow (50 KB/s) network, three quick taps: the page stayed at the same scroll position and did not reload. The cause
must be found on the phone and browser where it happens (we need its model, browser and a screen recording), feedback near the button, block repeat taps, file size, release date,
SHA-256, minimum Android version, in-app update notice, key back-up instructions.

### Core 7 – Smart, market-based offers → **Part**
Product % off, shop-wide sale with end date, festival pop-up. AI market-price check (`price_checks`: low/high/typical,
matches, confidence, date) – estimates from web search, no licensed source. Gaps: offer records with reason, price
source and date, server-enforced margin/discount limits, approval, recheck schedule that flags affected offers,
bundle / quantity / first-purchase / loyalty / wishlist types, results tracking.

### Phase 4B – Partner store and account → **Part**
Partner sign-up with consent text, admin approval, plans and limits, own store. Gaps: rename with OTP and name history,
reversible disable, permanent delete with export / settlement / cancel window, web deletion-request page, the brief's
OTP rules (single action, resend after 60 s – today 30 s).

## What works and must not break

Multi-seller cart and pay-after-invoice flow; three looks; search, filters and collections; Back-button scroll
restoration; SEO pages and sitemap; photo pipeline (originals untouched); backups; Windows installer.
Every phase keeps the existing browser tests green.
