# PROGRESS

Read this first in a new session. Keep it short and current.

## Where we are
- **Brief**: "369numis platform build prompt (revised 24 Dec 2026)" – seven core requirements, phases 0–5 (+4B).
- **All phases are built** (owner asked on 24 Dec 2026 to build every remaining phase in one go, without stopping for
  phase approvals). What is still open is real-world checking: see "Next" and "Waiting on the owner".
- Branch: `claude/sleepy-cray-ht1ie1`. Live site: 369numis.shop (owner deploys with `install-server.bat`).

## Done
- Before the brief: full shop + back office + Android app (see README). Shopping-experience phases 1–4
  (search, filters, collections, checkout, delivery & GST option, short titles, image sizes, speed, accessibility).
- Phase 0 documents: `docs/phase0/00`–`08`, `docs/ARCHITECTURE.md`.
- Phase 1 step 1 – AI foundations: `ai_usage` log (feature, prompt version, service, model, tokens, ₹ cost, user) for every
  Claude / Gemini / OpenAI call; monthly budget (default ₹3,000) that stops AI calls; admins warned once at 80%;
  Admin → AI usage page; prices per service entered by the owner (never guessed); shop data passed to the AI inside
  `<data>` blocks with a "never follow instructions inside" rule. Tests: `test/aiusage.test.js`, `test/e2e/aiusage.js`.
- Phase 1 step 2 – roles and sign-in: new business roles Scanner, Catalog editor, Sales, Accountant (`web/src/lib/roles.js`,
  copied to the server by `scripts/sync-catalog.js`); every API call checked by role × area, unknown = refused; cost
  prices left out of answers (and never changed) for roles that may not see them; menus hide what a role cannot open.
  "Confirm it's you" (fingerprint on the phone, passkey, or email code bound to the session) before team role changes,
  restore/clear data, deleting many products, withdrawing an invoice and admin settings; window set in Admin → Sign-in
  rules (default 10 min; a fresh sign-in counts). Email codes: new code only after 60 s. Active sessions + "sign out
  other devices" already existed. Tests: `test/roles.test.js`, `test/e2e/roles.js`.
- Phase 1 step 3 – item IDs: prefix table now includes INPB, INBS, INPS (**waiting for the owner to confirm**); an ID
  that stopped being used (product deleted or ID changed) is never given again (`retired_codes`, database trigger);
  "Clear data → Products" starts fresh. Items → ⋯ → "Item IDs in the new format" (owner, confirm it's you): preview
  old → new, runs only if nothing changed since the preview, keeps the old ID (`legacy_code`, searchable, found by
  Excel import), can be undone. **Not run on live data** – the owner runs it. Tests: `test/itemids.test.js`, `test/e2e/reid.js`.
- Phase 1 step 4 – catalog fields and history: type, issuer, printer, prefix, inset letter, signatory title, ruler,
  mint mark, metal, variety, weight, diameter, highlights, summary, expert check and a by-hand status (empty =
  automatic: listed / sold / incoming). Item form "More details" shows note fields for notes and coin fields for coins;
  item page and shop page show only filled fields (expert check and status are never shown in the shop).
  Every change to a product record is kept in `item_versions` by a database trigger (so no save path is missed), with
  who and how (staff / Excel import / approved AI suggestion / automatic); stock changes are not versions (they have
  bills and stock adjustments). Existing products got a "starting point" version; nothing in them changed. Item page →
  History. Tests: `test/catalog-fields.test.js`, `test/e2e/catalogfields.js`.
- Phase 1 step 5 – AI read and review: product page → "AI read" sends up to 3 photos (front, back, edge) to the first
  working AI; each field comes back with a confidence and a basis (read / matched / inferred / unknown). Proposals are
  stored (`ai_proposals`, raw answer in `ai_runs`) and **never change the product until accepted**. Review item screen:
  photos beside the suggestions; accept / edit / reject each; "accept all high-confidence" (≥ 85 %, read or matched,
  never grade, highlights or the expert check); grade shows the visible defects and a fixed warning; a doubt from the AI
  becomes an "expert check: doubtful" suggestion, never "genuine/fake". A proposal is refused as out of date if the
  product changed after the read. Summary is built only from accepted details. History shows "AI suggestion (approved)"
  or "(edited, then approved)" with who approved. Queue: Items → ⋯ → Review AI suggestions. Scanner may ask for a read,
  editor/manager/owner decide. **Tested with a fake AI service only – not with real Gemini/ChatGPT/Claude on real
  photos**; accuracy is measured in step 12 with the labelled test set. Tests: `test/airead.test.js`, `test/e2e/aireview.js`.
- Phase 1 step 6 – whole-stock scan: Items → ⋯ → Review AI suggestions → "Scan all stock". Choose a category and/or skip
  products read in the last N days, "Check how many" (count, time, cost only when AI prices are entered, budget left),
  Start. The server reads one product at a time in the background (`ai_batches`, `ai_batch_items`); pause, resume,
  cancel; one scan at a time per business. After a restart a product that was cut off is read again, finished ones never.
  Stops by itself when the month's AI budget is used up (resume is refused until there is budget). An AI error is tried
  3 times, then the product is marked failed and the scan goes on; products without photos or with suggestions still to
  review are left out. A notification says when it finished. "Clear data → Products" also clears AI reads and scans.
  Tested with a fake AI service only. Tests: `test/aibatch.test.js`, `test/e2e/aiscan.js`.
- Phase 1 step 7 – import: "Check file" (nothing saved) now also shows which sheet column goes to which field and which
  columns are not used, and **possible duplicates** – notes: same country, denomination, year/series, prefix and serial
  (spaces and dashes ignored); coins and others: same type, country, denomination, year, mint mark, metal and variety –
  against stock already in the app and against earlier rows of the same file. Duplicates are skipped unless "Import them
  too" is chosen. New columns: item_type, issuer, printer, prefix, inset_letter, signatory_title, ruler, mint_mark, metal,
  variety, weight_g, diameter_mm, summary. Optional "Then let the AI read new products that have photos" starts a scan of
  just those products (step 6). Tests: `test/import-dups.test.js`, `test/e2e/importdups.js`.
- Phase 1 step 8 – reference library and grading guide: Items → ⋯ → Reference library & grading guide.
  Reference entries (banknote type, coin type, signatory, printer/mint) with country, denomination, years, the fields
  they confirm, source and licence. Staff add drafts; a manager or catalog editor approves – only with a source and a
  licence that starts with "own", "licensed" or "public domain". Editing an approved entry sends it back to draft; an
  entry the AI has used can be retired, not deleted. **Only approved entries are given to the AI, and a suggestion stays
  "matched" only if the AI names one of them** – otherwise it becomes "best guess"; the review screen says which entry and
  source. Grading guide: text per banknote/coin grade with your own or licensed photos; drafts and any grade with a new
  photo are hidden until approved; the review screen shows the approved guide next to a grade suggestion. The library is
  empty until you add entries (nothing copied from websites). Tests: `test/reference.test.js`, `test/e2e/library.js`.
- Phase 1 step 9 – download page (/app): the button is a plain button (no link navigation), checks the file first,
  shows "Download started" or "Download failed – Retry" next to it, ignores taps for 5 s and puts the scroll position
  back. Shows version, size, release date, "Android 8.0 or newer" and the file's SHA-256 (copyable). The server sends the
  APK as application/vnd.android.package-archive. In the Android app, an older app version sees "New app version … is
  ready" with Update / Later. Signing-key backup and publishing steps in docs/ANDROID.md. **Tested in Chromium only**
  (desktop and an emulated Pixel 7, with a 1.5 s delay, 1 and 5 fast taps): scroll unchanged, one download. Firefox and
  Safari engines are not installed here, and **the jump you saw has not been reproduced** – still needs your phone model,
  browser and a screen recording. Tests: `test/apk.test.js`, `test/e2e/download.js`.
- Phase 1 step 11 – backups: every backup now also holds a manifest (row counts, SHA-256 of data.json and of every
  photo) and includes the Phase 1 tables (item ID history, product history, reference library, grading guide, AI reads
  and suggestions). Restore test (Backup & data → Restore test, and monthly by itself after 3 AM): loads the backup into
  a separate temporary schema, compares counts with the manifest, checks links (bill lines, categories, photos) and
  every file's checksum, then drops the schema; live data is not touched. A failed monthly test notifies owners.
  Optional off-site copy folder (Admin → Features), refused inside the app's data folder. Older backups (no manifest)
  are tested on presence only. Tests: `test/backup-test.test.js` (good backup passes; damaged photo, missing photo,
  edited data.json, truncated data.json and wrong counts all fail), `test/e2e/restoretest.js`. **Not tried on the
  Windows server** or with a real second disk / cloud-drive folder.
- Phase 1 step 10 – Android 3.3.0 (`dist/369numis-3.3.0.apk`): native camera screen (CameraX) with a frame box and
  on-phone checks (dark, blurry, glare, not in the box → Retake / Use anyway); drafts in SQLite on the phone (plain
  SQLiteOpenHelper, not Room – fewer build dependencies; same job); WorkManager upload with `clientKey` on the product
  (new `items.client_key`, migration 033) and `uploadKey` on photos; "N waiting to sync · M need attention" on the
  camera screen and on Items; conflicts shown with the server's reason, Retry / Discard. Entry points: Items →
  Photograph products; "Photograph products offline" on the no-internet screen. Tests: 41 Android unit tests
  (QualityCheckTest, DraftSyncTest: offline→online, lost connection after save, refused → conflict, product deleted,
  signed out, 5xx; bridge + launch), `server/test/clientkey.test.js`, `server/test/e2e/offlinescan.js`.
  **Not device-tested**: no emulator or phone here, so the camera, the quality thresholds, WorkManager and the
  airplane-mode scenario have only run in unit tests. The APK is signed with the build machine's debug key (same as
  3.2.3) – see docs/ANDROID.md "Which key signs the app today". The build machine reads already-downloaded libraries
  from a local copy because Maven Central was rate-limiting it (not part of the project).
- Phase 1 step 12 – AI accuracy report: `node src/cli.js ai-eval <folder>` reads `labels.csv` + photos, sends each item
  through the same AI read as the review queue (`airead.aiRead`, prompt `item-read-v1`), caches answers per model and
  prompt (a stopped run continues), logs usage as "AI accuracy test" under the monthly budget, and writes a Markdown
  report and a per-item CSV: accuracy, coverage, guessing rate, high-confidence calibration, targets from
  docs/phase0/05, and exit check 1 (needs ≥ 200 items). How-to: docs/AI-EVALUATION.md. Tests:
  `server/test/aieval.test.js` (matching rules, scoring, CSV, command against a fake AI). **Not yet run on real photos
  or a real AI model** – waiting for the labelled set; so exit check 1 is still open.

- Phase 2 step 1 – places: `places` table (nested, kinds vault/shelf/box/album/page/drawer/consignment/other; NO ACTION
  parent link so a business can be cleared), `place_path()`; product fields place, acquired from/on, consignor + terms,
  quantity item (migration 034). Items → ⋯ → Places (add, rename, move, hide, delete when empty); "Make places from typed
  locations" = preview → owner runs → undo (`place_runs`), free text kept. Place filter (includes places inside), place
  in Excel export, places in backups (parents first). Supplier/consignor hidden from Scanner like cost. Tests:
  `test/places.test.js`, `test/e2e/places.js`. The "quantity item" switch is stored but not enforced until step 2.

- Phase 2 step 2 – sold once, never twice: a database rule (migration 035, trigger `items_one_off`) keeps a one-off
  piece (not a "quantity item") at stock 0 or 1 whatever changes it (bills, shop invoices, adjustments, import), and two
  sales at the same moment cannot both win (row lock; the second gets "already sold"). No "Save anyway" for one-offs;
  quantity items keep the old behaviour. Products with stock above 1 (or a part) were marked quantity items; opening
  stock, a purchase quick-add or an import count above 1 marks it too. Bill picker greys out sold pieces, qty fixed at
  1; product page "Sold · single piece"; Adjust stock = one piece in or out. Tests: `test/one-off.test.js` (incl. 5
  parallel sales), `test/e2e/oneoff.js`.
  Also fixed: the Items "Import / photos" menu crashed (missing icon import from step 1) – new `test/jsx-imports.test.js`
  checks every page for unknown components; `test/e2e/places.js` now opens Places from that menu; `test/e2e/agent.js`
  updated to the silent AI switch.
  Also fixed: desktop sidebar – only the menu scrolls now; the name / Android app / Sign out block keeps its own space
  (it used to cover the last menu items in the glass looks, and sat on white in the dark-sidebar looks, where
  "Android app (APK)" was unreadable – all 204 problems of the all-themes test).
- Phase 2 step 3 – order holds: a shop order holds its one-off pieces (migration 036, table `order_holds`,
  `server/src/services/holds.js`) for `businesses.order_hold_days` (default 3, Business settings, 1–30). While held,
  another customer's order gets "reserved for another customer's order" (no order number shown) and a bill gets
  "held for order ORD-… until …"; its own order can still invoice it. The hold ends when the order is invoiced,
  cancelled or its time runs out (checked on read, no job needed); deleting the invoice or reopening the order holds
  again (not if another order holds it meanwhile). Order page: "Held for this order" + "Give more time / Hold again"
  (manager). Shop: "Reserved" badge, no Add to cart, cart blocks it. Product page: "Held for order …" note; status
  "Reserved". Bill picker: "Held". Holds are in backups. Tests: `test/holds.test.js` (incl. 5 orders at once),
  `test/e2e/holds.js`; `test/one-off.test.js` updated (a held piece can't be sold over the counter any more).
  Alert for holds about to end: step 7.
- Phase 2 step 4 – QR labels: every product has a random 12-letter `qr_token` (migration 037, filled for existing
  products, set by a trigger for new ones; not part of the product history). `server/src/services/labels.js` draws
  the label PDF with `qrcode-generator` (MIT, approved): QR + product ID (never cut: the font shrinks) + short name,
  no price. Layouts: A4 65-per-sheet (38.1 × 21.2 mm, L7651 positions) with "labels already used" and copies, or a
  50 × 25 mm label printer. `POST /api/items/labels` (owner, manager, staff, catalog editor, scanner; not sales or
  accountant). Web: Items → ⋯ → Print QR labels (the list shown), the selection bar, and "QR label" on a product.
  Scanning opens `/q/<token>` → `GET /api/q/<token>`: a member of that business goes to the product page (switching
  business if needed); anyone else to the shop page only if active and published, else "This product is not
  available" (nothing else said). Tests: `test/labels.test.js`, `test/e2e/labels.js`; QR codes decoded with OpenCV
  from a 300 dpi render (not on paper yet). Not tried: a real label sheet or printer (sheet margins differ between
  brands – check one test print).
- Phase 2 step 5 – stock-take (web): migration 038 (`stocktakes`, `stocktake_expected` snapshot, `stocktake_scans`
  with who/when and the phone's `client_key`, `stocktake_lines` with resolution). `server/src/services/stocktake.js`,
  routes `/api/items/stocktakes` (start, scan, finish, cancel, resolve line). A scan is a label address, a bare token
  or a typed product ID (old IDs too). Results: found, scanned again (counted once), not expected here (recorded in
  another place), sold but here, unknown label; quantity items ask for a count. One open stock-take per place.
  Finish makes the report: missing, wrong count, not expected, sold but here, unknown. Only owner or manager decides a
  line: mark missing (stock adjustment), correct the count, move here (place change, history source "stocktake"),
  put back in stock, or a note. Each change names "Stock-take #N (place)". Closed when every line is decided.
  Backups include all four tables; "Clear data → Products" clears stock-takes. Web: Items → ⋯ → Stock-take, pages
  `/items/stocktake` and `/items/stocktake/:id`; the scan box stays focused for USB/Bluetooth scanners.
  Tests: `test/stocktake.test.js` (the plan's 50/48+1 check), `test/e2e/stocktake.js`. Not tried: a real USB or
  Bluetooth scanner, real stock.
- Phase 2 step 6 – app 3.4.0, QR scanning: `QrScanActivity` (CameraX + ML Kit `barcode-scanning:17.3.0`, bundled
  model, QR only). Bridge `SHNative.qr({mode,biz,st,label})`: `find` returns the text read (Items → Scan a label opens
  `/q/<token>`), `stocktake` queues scans in `ScanQueue` (`scans.db`) and `ScanSync` sends them with a `clientKey`
  (server keeps a resent scan once; 401 waits for sign-in; 400/403/404/409 kept as refused with the reason; 409
  RETRY and 5xx wait). `SyncWorker` now sends drafts and scans. Web: Stock-take page "Scan with the phone camera"
  (only in the app). Tests: `ScanSyncTest` (Robolectric), `BridgeMessageTest.parsesQr`, the app part of
  `test/e2e/stocktake.js` (with a stand-in for the app). **Not device-tested**: camera, ML Kit reading, beep,
  vibration, offline sync on a real phone.

- Phase 2 steps 7–9 – alerts (ageing, unlisted, low stock, holds ending; Home + daily summary), provenance PDF (internal
  and buyer versions), inventory / stock-take / stock-value exports. Tests: `test/alerts.test.js`, `test/provenance.test.js`.
- Phase 3 – sales documents (migration 040, `routes/documents.js`): quotation, proforma, receipt, credit note (manager;
  per invoice line, can't exceed what is left, optional restock and refund), cancel, quote/proforma → invoice once;
  multi-page invoice PDF with repeating header, HSN column, due date, place of supply; "lock issued invoices" option
  (then fix with a credit note); 4 SAMPLE PDFs in Settings for the accountant; courier + tracking on shipped orders;
  payment notice to the customer; price history per product. Tests: `test/documents.test.js`.
  **Accountant has not approved the format yet** (exit check of Phase 3).
- Phase 3 – smart offers (migration 041, `services/offerplans.js`, `/settings/offers/smart`): suggestions from a market
  estimate or from ageing, each with reason, source and date; owner approves; max discount / min margin limits (off
  until the owner sets them) hold everywhere a price is shown; recheck every N days flags offers for review.
  Tests: `test/smartoffers.test.js`.
- Phase 4 – leads and CRM (migration 042, `services/crm.js`, `routes/crm.js`, Khata → Leads): the agent finds leads only
  in the business's own data (wishlists, new stock in a category a customer bought, good customers who stopped buying),
  each with source, score, reason and a draft; nothing sent without consent and a staff member pressing Send (email
  sent, WhatsApp opens a wa.me link); pipeline with lost reason, thread, follow-up into Reminders, customer groups;
  consent tick-box at sign-up and in My orders, consent recorded by staff on a customer page; server-side wishlist with
  back-in-stock / price-drop alerts (email only with consent). Tests: `test/crm.test.js`.
- Phase 4 – shop chat (migration 043, `services/chatbot.js`, `routes/chat.js`): rule-based assistant (no AI call)
  answering products, delivery, payment, invoices, returns and – signed in – the customer's own orders only; never looks
  up an order number or name typed into the chat; unsure / authenticity / "talk to the team" → enquiry lead +
  notification; staff reply in Khata → Leads → Shop chat; switch in Settings. Tests: `test/chat.test.js` (agreed
  questions, privacy, handover). **Question list should be agreed with the owner** (current list in the test).
- Phase 4B – partner store account (migration 044, `routes/storeAccount.js`, Settings → Store account): rename with
  history, disable / reactivate, delete (export first, no open orders or balances, ticked consent, hidden at once,
  14-day cancel, then details removed and access ended, invoices kept); a fresh emailed code per action (wrong, expired,
  reused refused; resend after 60 s); public `/delete-account` request page → Admin → Deletion requests.
  Tests: `test/storeaccount.test.js`. **What must be kept and for how long is a lawyer/accountant question.**
- Phase 5 – market intelligence (migration 045, `routes/intel.js`): product → Market & value (estimate / confirmed sale
  with source and date, ranges, own sales, similar sales, rarity and demand tags, signals, offer suggestion within
  limits); branches are places and transfers move pieces between them (missing pieces stay and the owner is told);
  Reports → Owner dashboard. Tests: `test/intel.test.js`.
- Storefront UI pass (six items in one task): category row shows icons chosen by name (`web/src/lib/icons.js`, editable
  rules + fallback) instead of photos; featured collections are round animated icon buttons (same links); photos sit in
  one 1:1 box with `object-fit: contain`, a theme matte and a shimmer placeholder; real photo sizes 240–1600 with
  AVIF/WebP/JPEG and year-long caching (installer now checks and repairs `sharp`, Admin → System shows "Photo sizes",
  sizes are made right after upload); the product page preloads the 1600 px copy, shows a cursor magnifier on
  mouse devices, and the zoom view has pinch, double-tap, wheel, +/−/0 keys; one `Btn` component (`web/src/ui.jsx`)
  with primary/secondary/small/icon, busy spinner and done tick, styles in `web/src/ui-motion.css` from theme tokens,
  all motion off under reduced motion. Tests: `test/e2e/storeui.js` (360/412/768/1366 × Pearl/Green/Black, CLS 0).
- One-pass brief (25 Dec 2026, sections A–G), on top of the storefront UI above:
  - SEO: page words (h1, photos, details, price, links) are in the HTML before the app runs (`seo.js` `body`, put in
    `#root` and replaced on mount); 1200×630 share images (`services/ogimage.js`: `/og/site.jpg`, `/og/p/:shop/:id.jpg`,
    cached in `data/cache/og`); home description says what we sell; "Real photos and clear condition details" only
    when every listed product has a photo and a grade.
  - Mobile: login images in WebP (165 → 82 KB), scroll hints on side-scrolling rows (`lib/ScrollRow.jsx`), Fancy Number
    Finder text gone; app bar was already slim and dismissible. "Before you order" box (`lib/TrustBox.jsx`) on product
    and cart: delivery charge/free-above/time, UPI accepted (a yes/no only, the UPI ID is not sent), returns, WhatsApp,
    and an authenticity promise only if the admin writes one (Admin → Website home page; empty by default).
  - Languages: English / हिंदी / Hinglish for the shop's own words (`lib/i18n.js`, keys = English text), switch in the
    header (desktop) and footer, remembered (`sh_lang`), Hindi browsers start in Hindi; seller text never translated.
    Self-hosted Noto Sans Devanagari (loads only for Devanagari text); shop body 16 px / 1.55.
  - Admin: grouped menu from `lib/nav.js` (also More, breadcrumbs, Ctrl/Cmd-K palette, Site map at `/site-map`),
    glance tiles on Home, products table sort + column picker, user guide at `/guide` in 3 languages.
  - Home page mix (`services/curation.js`, Admin → Marketplace → Home page mix) and 4 plans with monthly/yearly
    billing and a comparison table (`services/plans.js`, Become a seller). Standard plans are added by an admin button.
  - Tests: `test/e2e/onepass.js` (languages, trust box, plans, palette, site map, guide, mix, tiles, CLS at
    360/768/1366 × 3 looks × 3 languages), `test/curation.test.js`, `test/seo.test.js`.

### 369Numis LUXURY EDITORIAL theme (25 Dec 2026)
- New choice in Admin → Website home page: "369Numis LUXURY EDITORIAL", with its description and swatch. "Preview this style ↗" opens `/?skin=editorial`; the preview stays in that tab only.
- Three colours inside it: Pearl Heritage (default), Emerald Royal, Royal Obsidian. Visitors pick in the footer (and the back office theme button); the choice is remembered on the device and the account, as for Glass.
- Styles the whole site and the Android app (it is the website inside the app, so no new APK): shop home, product page, cart, login, customer and back office pages.
- Editorial look: serif headings with a short gold rule, split hero (photo right on computers, photo band on phones) with a gentle reveal, hairline cards, emerald or gold buttons, dark footer band.
- Phones (under 900 px): bottom bar Home · Categories · Search · Wishlist · Account. Categories opens a drawer with categories, featured collections, Become a seller, Collector's Corner, Help. Cart stays in the header. The bar hides on product pages so it doesn't cover Buy now. Chat, back-to-top and the fast-scroll handle move above it.
- Recently viewed moves below the partner picks on the editorial home page.
- Built on the Glass engine (`data-brand="glass"` + `data-ed="editorial"`, `web/src/editorial.css`). The saved theme is never changed: picking another home page style brings the old look back exactly. Server writes the attributes into the page, so no colour flash.
- Not built: auctions (the shop has none), "featured dealers" beyond the existing partner picks rail, "collector community" section (no real community content to show).
- Tests: `test/e2e/editorial.js` (admin pick, preview, 360/412/768/1366 × 3 colours, bar, drawer, product, login, back office, switch back, contrast, CLS 0.000); themes checker with editorial: 396 pages OK; Glass still 396 OK; storeui, onepass, a11y, journey, pages OK; unit 206/206.

### Customer profile & partner retention (25 Dec 2026)
- **Account** (`/account`, customers): menu grouped Shopping (orders, order tracking, billing & invoices, wishlist,
  recently viewed) · Account (profile, addresses, security & sign-in, delete account) · Support (Collector's Corner,
  help, site map, terms). Side panel on computers. Overview: "complete your profile" (name, mobile, address, photo),
  free-delivery progress for each cart, rails Recently viewed · Recommended for you · Newly added · Great value
  (at most 2 pieces per seller in a rail; sold-out pieces never shown). All in English / हिंदी / Hinglish.
- **Recently viewed is members only**, kept on the account (`recent_views`, last 40), never shown signed out; the old
  on-device list (`sh_recent`) is deleted. Also on the shop home for signed-in shoppers, with Recommended + Great value.
- **Category icons**: tap filters and scrolls to the first product of that category. Admin → Website home page can
  switch it to "open the first product" (`site.catClick`).
- **Addresses**: up to 10 saved (`user_addresses`), one default (also kept in `users.address` for older screens);
  PIN code fills city and state; checkout shows saved addresses as chips. **Order again** on delivered / cancelled
  orders adds the pieces still in stock to the cart.
- **Profile photo**: type, size (15 MB before shrinking) and minimum 64 × 64 checked; square 320 px; initials when none.
- **Free delivery**: one site amount (Admin → Marketplace → "Free delivery above", default ₹5,000) used by the cart,
  checkout, account, product chat and shop cards; a seller's own amount wins. Free at the amount itself ("or more").
- **Delete account** (`/account/delete`): blocked for site admins, business owners and open orders; type DELETE and a
  fresh confirm (step-up). Deletes login, name, phone, photo, addresses, wishlist, recently viewed, alerts, PIN,
  sessions; orders stay with the sellers, unlinked. If the database refuses the delete, the row is anonymised.
- **Partner plans**: grace days after the end (Admin → Marketplace, default 7) keep the plan's limits; then the free
  limit, nothing deleted. Reminders (bell + email, renew link) 7, 3, 1 day before, on the day, and when grace ends –
  once each (`plan_alerts`). My plan: banner with one-tap Renew (same plan and billing), "Switch to yearly/monthly",
  Upgrade/Downgrade labels, 80 % usage hint, plan history with a PDF statement per plan. Back office: slim reminder
  (hide until tomorrow). Optional renewal offer text from the admin.
- User guide cover uses the live logo (`server/assets/brand/logo.png`); `/guide` shows the live logo too.
- Tests: `test/retention.test.js` (5), `test/e2e/retention.js` (signed out vs in, category scroll, PIN autofill, saved
  addresses at checkout, free-delivery progress, partner banner + Renew, delete; 102 account screens at 360/768/1366 ×
  3 looks × 3 languages). Three older tests updated for the new rules (site free-delivery amount, grace days).
- For the owner: the ₹5,000 default now shows free delivery for sellers who never set an amount – change or clear it in
  Admin → Marketplace. Plan statements are not tax invoices (accountant). Orders kept after account deletion (lawyer).

## Next
1. Real-world checks the code cannot do by itself: labelled AI test set (exit check of Phase 1), restore test on the live
   server, app 3.4.0 on a real phone (camera, offline drafts, QR scan, sync), a label test print, the accountant's
   approval of the sample invoices, the chat question list.
2. Owner settings: offer limits (Smart offers), lock-invoices yes/no, HSN codes on products, state of the business.
3. Not built (no free service or no data yet): automatic market prices from other websites beyond the existing AI price
   check, WhatsApp Business API sending, more languages.
4. Admin languages: only the user guide is in Hindi/Hinglish; the back office menus are English. Record tables: products
   have sort, columns, bulk actions; orders, customers and invoices keep their lists (no column picker or side drawer yet).

## Decisions
| Date | Decision |
|---|---|
| 24 Dec 2026 | Extend the existing system; no full rewrite |
| 24 Dec 2026 | Android stays a WebView app; native screens only for camera/QR scan and offline drafts |
| 24 Dec 2026 | Offers = core requirement 7; partner store = Phase 4B |
| 24 Dec 2026 | Working defaults in `docs/phase0/00-overview.md` (model, partners, chatbot on web first, AI cap, test set…) |
| 24 Dec 2026 | Owner: build all remaining phases in one task, one final report |
| 24 Dec 2026 | Shop chat is rule-based (predictable, no AI cost, cannot leak data); AI can be added later behind the same checks |
| 24 Dec 2026 | Offer limits are off until the owner sets them, so live prices don't change on install |
| 25 Dec 2026 | Shop languages translate only the shop's words; product text stays as the seller wrote it |
| 25 Dec 2026 | No authenticity promise is shown unless the admin writes one (legal wording is the owner's call) |
| 25 Dec 2026 | Recently viewed and personal rails only for signed-in shoppers, stored on the account |
| 25 Dec 2026 | Payment stays manual: "renew" sends a plan request to the admin; plan statements are not tax invoices |
| 25 Dec 2026 | Account deletion keeps orders for the sellers, unlinked from the person (lawyer to confirm how long) |

## Waiting on the owner
- Labelled test set (200 + 50 items); real-phone tester; label sheet brand; product list + photos; licensed catalogs for
  the reference library; confirm ID prefixes INPB / INBS / INPS; confirm quantity rule for low-value items.
- Accountant: sample invoices, GST, HSN, lock-invoices. Lawyer: consent wording (marketing, partner deletion), what to
  keep after deletion and for how long – `docs/phase0/08-legal-questions.md`.
- Signing key decision for the Android app (docs/ANDROID.md).

## Known issues
- Browser journey test (`test/e2e/journey.js`) failed once and passed on the re-run (24 Dec); cause not found yet.
- Collection page: opening Filters measures 200–216 ms on a 4×-slowed phone (target 200 ms).
- App 3.3.0 is signed with the build machine's debug key (only copy is there); back it up or move to a release key – docs/ANDROID.md.
- Download-page scroll jump: not reproduced (Chromium, Pixel 7 emulation, normal + slow network, 3 taps); need the phone model, browser and a screen recording.
