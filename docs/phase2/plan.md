# Phase 2 – Inventory: plan

Status: **waiting for owner approval** · 24 Dec 2026 · Phase 1 built (its exit checks are still open: labelled AI
test set, live restore test, real-phone test of app 3.3.0, download page on the owner's phone).

Phase 2 is core requirement 3 (smart inventory) plus the provenance PDF and exports: every piece has a QR label and a
place, a stock-take shows what is missing or misplaced, a sold piece can never be sold again, and slow or unlisted stock
raises alerts.

## What exists today (checked in the code)
- Stock is a number per product; bills and shop invoices change it. A sale can go below zero when staff tap
  **"Sell anyway"** – for a one-off note or coin that means it can be sold twice.
- A shop order checks stock when it is placed, but stock only goes down when the invoice is made. Two customers can
  order the same single piece and both orders wait for approval.
- Location is one free-text box ("Album 3, Page 2"). No QR labels, no stock-take.
- Alerts: low stock only (min stock per product). Exports: inventory PDF and Excel.

## Exit checks (from the brief and the Phase 0 test plan)
1. Print QR labels for 50 items; a stock-take scans 48 of them plus one item from elsewhere; the mismatch report lists
   2 missing + 1 unexpected.
2. Two people try to sell the same piece at the same moment: exactly one succeeds. A sold piece cannot be added to a
   new bill or order.
3. Ageing, low-stock and unlisted alerts appear for the right products.
4. **Records match physical stock**: you do a real stock-take of at least one location and the report matches.
5. All tests stay green; the Android scan screen is marked "not device-tested" until checked on a real phone.

## Build steps (each one tested, committed and keeping the app working)

| # | Step | What changes | Tests |
|---|---|---|---|
| 1 | **Places and inventory fields** | New list of **places** (vault, album, shelf, box, consignment – nested, e.g. Vault A › Album 3 › Page 12), managed in Items → Places. Product form gets: place, acquired from, acquired on, consigned by (a party) + terms, "quantity item" switch. Existing free-text locations become places only through a **preview → you approve → run → undo** step, like the ID change. The free text is kept. | old products unchanged until approved; preview = result; undo |
| 2 | **Sold once, never twice** | One-off pieces (everything not marked "quantity item") can only have stock 0 or 1: "Sell anyway" is not offered for them, a bill or order with a sold piece is refused with a clear message, and the stock row is locked while a sale is saved so two at once cannot both win. Products with stock above 1 today are marked "quantity item" automatically (they are already counted that way – nothing else changes). | parallel sale → exactly one succeeds; sold piece refused in bill, shop order, invoice, import |
| 3 | **Order holds** | A shop order **holds** its one-off pieces: nobody else can order or bill them while it waits. The hold ends when you invoice (sold), cancel or reject the order, or after **N days** without confirmation (you set N; suggested 3). Shown on the product ("Held for order #…, until …"). | hold blocks a second order and a bill; expiry frees it; cancel frees it |
| 4 | **QR labels** | Every product gets a random QR token (not the product number, so labels don't reveal your stock count). **Print labels** from Items (selected, filtered or one product): PDF for your label sheet or label printer, with QR + product ID + short name. Scanning a label with any phone camera opens `369numis.shop/q/…`: staff who are signed in see the product; a customer sees it in the shop only if it is published, otherwise "not available". | token unique; PDF layout matches the sheet; public scan never shows unpublished items |
| 5 | **Stock-take (web)** | Items → **Stock-take**: choose a place (or everything) → the app takes a snapshot of what should be there → scan labels (a USB/Bluetooth scanner, typing the ID, or the app camera from step 6) → live "expected 50 · found 48 · extra 1" → **Finish** → mismatch report: missing, unexpected (from another place), sold but present, unknown label. Quantity items: enter the counted number. Owner or manager resolves each line: **move here**, **mark missing**, **mark found/sold correction**, or **look into it** (note). Nothing changes until a line is resolved. Every stock-take is kept with who scanned what and when. | test-plan scenario (50/48/1); double scan counted once; resolve actions recorded in history |
| 6 | **Android scan screen (APK 3.4.0)** | Native QR scanning for stock-take and "find product": CameraX + Google ML Kit barcode scanning (works on the phone, free, no internet). Scans are stored on the phone and sent when online (same duplicate-safe pattern as offline drafts), so a stock-take in a vault without signal works. Vibration + sound per scan; "already scanned" warning. | unit tests for scan queue and sync; **real-phone check** |
| 7 | **Alerts** | Settings (Admin → Inventory alerts): **ageing** (in stock longer than N days, suggested 180), **unlisted** (in stock, has a photo, not in the shop after N days, suggested 14), **low stock** (existing), **held order expiring**. Shown on Home as one card with counts → filtered Items list; one daily notification summary to owner/manager (no e-mail unless you turn it on). Uses a new "listed on" date, filled for existing products from their history. | each alert lists exactly the right products; daily summary sent once |
| 8 | **Provenance PDF** | Per product: photos (front/back), all details, grade with the grading-guide text, highlights, place, history of changes, AI suggestions accepted and **who approved them**, expert check. Two versions: **internal** (also cost, acquired from, consignor) and **for the buyer** (no cost, no supplier or consignor names). | buyer version never contains cost or supplier; matches the product's history |
| 9 | **Exports** | Inventory CSV with every field and the current filters; stock-take report as PDF and CSV; stock value by place (cost and sale value). Existing PDF/Excel exports keep working. | CSV columns = fields; totals match the database |

## Data changes (all additive; nothing is deleted or renamed)
- New tables: `places` (name, kind, parent), `holds` (item, order, until, released), `stocktakes`,
  `stocktake_scans`, `stocktake_lines` (resolution, by, at).
- New product columns: `place_id`, `acquired_from`, `acquired_on`, `consignor_party_id`, `consign_terms`,
  `quantity_item`, `qr_token`, `listed_on`. Status may also be `missing`.
- One-time data steps that need your approval before they run on live data: (a) free-text locations → places
  (preview, approve, undo); (b) `quantity_item` = on for products with stock above 1; (c) QR tokens for existing
  products; (d) "listed on" filled from history.

## New libraries (your approval needed – all free)
| Library | Why | Size / cost |
|---|---|---|
| `qrcode-generator` (server, MIT, no dependencies) | Draw QR codes in the label PDF | ~60 KB; free |
| Google ML Kit barcode scanning (Android, bundled model) | Read QR labels with the phone camera, offline | APK grows by about 2.5 MB; free, no account |

No paid services. No AI is used in Phase 2.

## Who can do what
| Action | Owner | Manager | Catalog editor | Scanner | Sales | Accountant |
|---|---|---|---|---|---|---|
| Manage places, print labels | ✓ | ✓ | ✓ | labels only | – | – |
| Run a stock-take (scan) | ✓ | ✓ | ✓ | ✓ | – | – |
| Resolve mismatch lines | ✓ | ✓ | – | – | – | – |
| Alerts, provenance PDF, exports | ✓ | ✓ | ✓ | – | ✓ (no cost) | read-only |

Partners see and count only their own store.

## Questions (with the default I'll use if you don't answer)
1. **Labels**: which label sheet or printer do you have? *Default: A4 sheet of 65 labels (38 × 21 mm); a 50 × 25 mm
   thermal-printer size is also included.*
2. **What goes on a label**: *Default: QR, product ID, short name. No price (prices change, labels don't).*
3. **Places**: please list your real places (vaults, albums, boxes, shelves, consignment). *Default: built from the
   free-text locations you already typed, after your approval.*
4. **Order hold**: how many days may a shop order hold a piece without your confirmation? *Default: 3 days.*
5. **Ageing / unlisted** days: *Default: 180 / 14.* The brief also says "low value" alerts – what should that mean
   (e.g. items under ₹X sitting longer than N days)? *Default: left out until you say.*
6. **Quantity items**: confirm that identical items under ₹500 may be one product with a quantity (Phase 0 question).
7. **Provenance PDF for the buyer**: OK to leave out cost, supplier and consignor names? *Default: yes.*
8. **Who tests on a real phone** (scan screen), and which place should we use for the real stock-take?

## Not in Phase 2
Invoices, credit notes, payments and offers (Phase 3); branch transfers (Phase 5); image-similarity duplicate checks
(Phase 5, needs AI). The antiquities age rule waits for the lawyer (docs/phase0/08).
