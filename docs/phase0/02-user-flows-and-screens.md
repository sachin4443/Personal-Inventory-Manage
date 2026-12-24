# 02 – User flows and screens

Roles are defined in [04-permissions](04-permissions.md). Screens marked **(native)** are new native Android screens;
everything else is a web screen shown in the browser and inside the app. "Existing" = reuse and extend.

## Flows

### F1 – Scan a new item (scanner) – Phase 1
1. **Scan** → choose type (banknote / coin / set / other) and region → camera opens with the frame **(native)**.
2. Take front, back (coin: obverse, reverse, edge optional). Each photo is checked for size, blur, glare and whole item
   in frame; if poor, the screen says why and asks for a retake.
3. Works offline: photos and a draft are kept on the phone and sent when online (visible "waiting to sync" count).
4. Server stores the originals untouched, reserves the next ID (e.g. `INB-000123`) and queues an AI read.
5. Item lands in **Review queue** with status *incoming*.

### F2 – Review and approve (catalog editor) – Phase 1
1. **Review queue**: list of items with proposals, sorted by oldest; filters: unknown fields, low confidence, flagged.
2. **Review item**: photos (zoom) on one side; per field: current value | proposed value | confidence | basis
   (read / matched / inferred). Accept, edit or reject each field; "Accept all high-confidence".
3. Grade: proposed grade + visible defects + the fixed warning "Photos can miss pressing, repairs, cleaning and
   paper or metal problems." Staff choose the final grade.
4. Highlights (star note, error, fancy serial, rare signature/variety, commemorative) shown as chips to confirm.
5. "Doubtful – send to expert" flag. The system never states an item is genuine.
6. Approve → item becomes *listed* or stays *under review*. Every version is kept (raw AI output, edits, approved).

### F3 – Scan the whole stock (owner) – Phase 1
1. **AI scan of all products**: choose scope (all / category / not scanned since …), see the estimate
   (items, AI cost, time) and the remaining monthly AI budget.
2. Start → batch runs in the background; progress, pause, resume, cancel; survives server restarts.
3. Stops at the monthly cap and says so. Results go to the Review queue (F2).

### F4 – Import a product list (owner / catalog editor) – Phase 1
Upload Excel/CSV → column mapping → preview with **bad rows** and **possible duplicates** → import approved rows →
optional AI check of each record against its photos (results to Review queue).

### F5 – Stock-take (scanner) – Phase 2
1. **Stock-take** → choose location (shelf / album / vault / consignment) → scan QR labels **(native)**, also works
   without signal and syncs later.
2. Live count: expected vs scanned. Finish → **mismatch report**: missing, unexpected, wrong location, sold-but-present.
3. Owner resolves each line (move, mark missing, investigate).

### F6 – Sell an item (sales) – Phase 3
Find item (search or QR) → **reserve** (server lock, expires after N minutes) → quote or proforma → order →
tax invoice (locked when issued) → record payments (part payments, due date) → mark sold. A sold or reserved item
cannot be added to another sale. Corrections: cancel or credit note, never edit an issued invoice.

### F7 – Offer approval (owner / authorised staff, partner within limits) – Phase 3 (basic), Phase 5 (market-based)
Suggestions list → each shows reason, price source + date, expected margin, confidence, and "market data missing/old"
warnings → approve / edit / reject. The server refuses anything outside min margin, max discount, dates, usage and
stacking limits. Price recheck on schedule flags affected offers for review.

### F8 – Leads (sales) – Phase 4
Leads list (new → contacted → negotiating → won/lost + reason) → lead card: source, consent status, score with
reasons, next action, draft message → staff edit and approve → sent only if the person opted in; opt-outs honoured.

### F9 – Client chat (customer on the website) – Phase 4
Chat says it is an automated assistant → answers only from catalog, live stock, active offers, FAQ and (after
verifying the customer by OTP) their own orders → "Talk to a person" or low confidence → hand-over to staff with the
transcript and the item discussed → staff reply in the **Inbox** (one thread for web, later WhatsApp and email).

### F10 – Download the app (public) – Phase 1
`/app` → tap Download → page does not move; message near the button "Download started" (or "Failed – Retry");
repeated taps ignored while a download starts; version, size, date, minimum Android, SHA-256 and install steps shown.
In the app: "Update available" notice when a newer version is published.

### F11 – Partner store changes (partner) – Phase 4B
Rename (preview → OTP → history kept), disable (effects explained → consent → OTP), reactivate (OTP), delete
(export → settle open items → unticked consent → OTP → store hidden at once → cancellable for 14 days → personal data
deleted or anonymised, legal records kept). Web page for deletion requests without the app.

## Screen list

| Screen | Phase | New / existing |
|---|---|---|
| Scan (camera with frame, retake reasons) **(native)** | 1 | New (replaces web capture inside the app; web capture stays for browsers) |
| Offline drafts / sync status | 1 | New |
| Review queue | 1 | New (extends AI description check list) |
| Review item (side by side, confidence, basis, grade, highlights) | 1 | New |
| AI scan of all products (batch, budget, progress) | 1 | New |
| Import wizard (mapping, bad rows, duplicates) | 1 | Existing, extended |
| Item history (versions, who approved) | 1 | New |
| Reference library + grading guide (admin, sources approved by owner) | 1 | New |
| Admin → AI usage and budget | 1 | New |
| Admin → Audit log | 1 | Existing (activity), extended |
| Admin → Backups + restore test result | 1 | Existing, extended |
| Download page `/app` + in-app update notice | 1 | Existing, fixed and extended |
| Item status / location / provenance on item form | 2 | Existing form, extended |
| QR label printing (PDF, A4 sheets) | 2 | New |
| Stock-take **(native scan)** + mismatch report | 2 | New |
| Duplicates review | 2 | New |
| Alerts (low stock, ageing, unlisted, low value) | 2 | Existing (min stock), extended |
| Provenance PDF, CSV/PDF export | 2 | New |
| Documents: quote, proforma, invoice, receipt, credit note, refund | 3 | Existing invoice, extended |
| Payments and balances | 3 | Existing, extended |
| Tax rules (dated) | 3 | New |
| Offers: suggestions, approval, limits | 3 / 5 | Existing offers, extended |
| Leads pipeline + lead card | 4 | New |
| Chat widget (website) + staff Inbox | 4 | New |
| Customer profile, segments, wishlist alerts | 4 | New (wishlist moves from browser to account) |
| Partner store: rename, disable, delete + web deletion request | 4B | New |
| Market prices, similar sales, dashboard | 5 | Existing price check, extended |

All screens: simple words, large tap targets (≥ 44 px), the three looks, phone first.
