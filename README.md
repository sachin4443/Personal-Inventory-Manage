# 369numis

Inventory, purchases, sales, khata (customer and vendor balances), expenses and reminders for a shop or small business. It works in any browser on a phone or computer, and as an Android app.

**Live address:** https://369numis.shop

| Part | Folder | Technology |
|---|---|---|
| Server (API, PDFs, emails, backups) | `server/` | Node.js 20+, Express, PostgreSQL |
| Web app (phone and desktop layout) | `web/` → built into `server/public/` | React 18, Vite |
| Android app | `android/` → `dist/369numis-3.5.2.apk` | Kotlin, WebView, fingerprint (BiometricPrompt) |
| Windows server setup | `install-server.bat`, `deploy/windows/install.ps1` | IIS (URL Rewrite + ARR), win-acme SSL |

## Install on the Windows server

1. Copy this project to the server (git clone, or download the ZIP of the branch and unzip it).
2. Right-click **`install-server.bat`** and choose **Run as administrator**.
3. On the first run it asks for:
   - the PostgreSQL password, and
   - the Gmail address and app password used to send sign-in codes. You can skip this and fill it in later under **Admin → Email**.

   These are saved only on the server in `C:\SeetaramHisab\config.env`. They are never put in git.
4. Open https://369numis.shop and **register**. The first person who registers becomes the **admin**.

To **update** later, get the new files and run `install-server.bat` again. Your settings and data are kept, and database changes (new tables and columns) are applied automatically.

The full guide, with troubleshooting, is in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Features

- **Sign-in options**
  - Register with a code sent by email (OTP). The email code always works.
  - From **More → Sign-in & security** you can also add a **PIN**, **fingerprint** in the Android app, or **fingerprint/passkey** in the browser (Windows Hello, Touch ID).
  - You can see and sign out your other devices.
- **Items**
  - Stock, cost and sale price, categories, photos, and low-stock alerts.
  - Coin and note details (region, country, denomination, year, governor, serial, fancy number, grade) with automatic codes such as `IND-000001`, following the NUMISPRO template.
  - Several photos at once, a quick photo upload for items without one, and photos matched to items by file name.
  - Categories (one level, no sub categories), used everywhere: item form, filters, table, import / export and the online shop. Sub categories saved earlier stay in the database but are not shown or offered, and the AI no longer suggests them; an old `sub_category` column in an import file is still read.
  - A filter menu: photos (none, one, two or more), price (none, below cost, ranges or your own min / max), category, region, country, grade, year, stock, date added, website and status, with sort. Filters stay in the address, so a filtered list can be bookmarked.
  - A table view where name, prices, category (with **+ New** right in the list), grade, country, year, website and status are changed in place, and photos are added from the row. Many rows can be changed at once, including prices by a percentage.
  - Active / inactive / delete, one at a time or for many items together. Delete asks once, also for items that are in bills.
  - Stock adjustments, and public catalogue links you can share with customers.
- **Excel / CSV import and export**
  - Items (the NUMISPRO template), customers & vendors, and expenses.
  - The file is checked first, with a preview and the errors by row. Existing rows are skipped or updated.
- **Online shop**
  - The website's home page is the online shop: all published items with search, categories and sort, and a Login button with two choices: **Customer** and **Partner / Staff**. The Android app opens on the shop too (signed-in staff go straight to the dashboard). **Admin → Website home page** picks which shop is shown, or turns this off.
  - Each item is **Published** (default) or **Private**; private items never show on the website. Set it per item or for many items at once in Items.
  - Each business gets a shop link. Sharing a product on WhatsApp sends its photo and the product link.
  - A product link opens the shop with that product on top: one photo at a time, always shown whole (swipe or arrows for the next one), tap to zoom. Customers can select many products to order together.
  - At checkout a new customer fills one form (name, mobile, email, address, optional PIN): the account is made with that email (no code) and the order is placed. The details are saved and fill the next checkout.
  - **Customer portal** (My account): orders (all / active / completed), invoices to view or download, saved details, PIN and sign-out.
  - An order waits for the business. Under **More → Online orders** the business makes the invoice (GST as CGST + SGST, IGST or tax, delivery charge, discount), previews it, generates it and publishes it. Only then does the customer see it in **My account** and get the PDF by email.
  - Invoices can be edited (and published again), shared, downloaded or deleted. Orders are then shipped, delivered or cancelled.
  - A deal that does not go through is cancelled from the order list or the order, with a reason the customer sees. The invoice is removed, the stock comes back, and a cancelled order can be reopened.
  - Link previews show the product photo, name and price.
- **Partners**
  - Anyone who registers a new business (a partner) gets no business access until the site admin approves the request in **Admin → Partner requests** (the admin gets a notification and an email). Until then they can only shop as customers. Staff invited by a business join it at once.
- **Bills**
  - Purchases and sales with many items each. Stock updates automatically.
  - Discount and tax, part payments, and attached photos or PDFs.
  - Invoice PDF that you can send on WhatsApp.
- **Khata**
  - Balance for every customer and vendor, with a ledger.
  - "Got money" and "Gave money" entries, and a WhatsApp payment reminder.
- **Reminders**
  - One-time or repeating (daily, weekly, monthly, yearly), with snooze.
  - Alerts arrive as a phone notification, an email and an in-app notification.
- **Expenses** by category.
- **AI Agent** (side menu, or More → AI Agent)
  - Makes Facebook / Instagram posts of your products: a picture in one of six themes (drawn in the browser), a headline, price and caption with the shop link and hashtags.
  - Captions are written by Claude, Google Gemini or ChatGPT (OpenAI): add one or more API keys in Admin → AI Agent and set their order. When one fails (credit used up, key refused, network) the next is tried; with no key, or when none works, a ready-made caption is used.
  - "Make one for me" picks a product with a photo and the next free evening slot.
  - Posts are scheduled. An approval email and notification come 1 hour before; only approved posts are published, at their time. Unapproved posts are marked "missed".
  - Connect with "Continue with Facebook" (needs a Meta app: App ID and secret in Admin, and the redirect URI shown there) or paste a Page access token. Passwords are never used.
- **Reports** (PDF or Excel/CSV): stock value, low stock, sales, purchases, profit & loss, item-wise sales, khata balances, expenses and day book.
- **Team**
  - Invite people by email as manager, staff or viewer.
  - One login can run more than one business.
- **Backup & data**
  - A backup is made every night, and you can also make one yourself.
  - You can download or restore a backup.
  - You can clear selected data, for example all sales. A safety backup is made first.
- **Admin**
  - Change the logo and the app name. The icons and favicon are made from the new logo automatically.
  - Choose a theme and colours. The default, **369Numis Glass**, gives every visitor three looks to pick at the top right (Pearl White, Royal Green, Luxury Black; first visit Pearl White), remembered on the device and the account. One set of tokens in `web/src/glass.css`.
  - **SEO & Google**: titles, canonical links and JSON-LD on every public page, `/sitemap.xml`, `/robots.txt`, a Merchant Center feed, collection pages, Learn articles, product SEO health, a change record and a backlink outreach list. See [docs/SEO.md](docs/SEO.md).
  - Set up email (SMTP) and send a test email.
  - Set sign-in rules, and manage users and system info.
  - **Website analytics**: visitors, visits, page views, registrations, shop orders, where visitors came from and the most viewed products.
- **Growth and partners**
  - Leads (Khata → Leads): found in your own data, each with a reason and a draft; nothing is sent without consent and a press on Send.
  - Shop chat: an assistant answers simple questions; the rest comes to your team.
  - Partners can rename, disable or delete their store (Settings → Store account), each with a code emailed to them.
- **Market and branches**
  - Market & value on each product: prices labelled estimate or confirmed sale, with sources.
  - Transfers between branches, and an owner dashboard under Reports.
- **Home page tiles and deals**
  - The home page is a grid of tiles (Platform admin → Home tiles & deals): deal groups, collections, categories, one product, the app or any page. Each tile has a size, style, badge, order and dates (for festivals). The grid fills its gaps on its own; the older long list is one switch away.
  - Deal groups with their own pages (`/deals/…`): Deal for you, 50% off (from a real MRP on the product), Under ₹500, Free delivery, Gifts, Continue shopping (signed-in only), Newly added, Top rated. The amounts are settings.
  - Each tile shows photos of its own products that change slowly (cross-fade and a slow zoom, a different order each visit, never in step), with a small animation on its icon (a truck drives, a tag swings, a globe turns …). It stops off-screen and in a hidden tab, at most 3 tiles move at once on small phones, and visitors who ask for less motion see one still picture. Per tile, the admin can choose product photos, their own pictures (up to 6) or icon only, the seconds per picture, and switch the movement off.
  - A short footer: the full "369 NUMIS" wordmark with the tagline, one WhatsApp line and a small Android-app badge; three columns (Shop, Collectors, Company & help, with one "Your account" link; account pages are in the profile menu); and one slim bottom bar (© year, Terms, Privacy, Return policy, Site map, UPI · Pay after invoice · Secure, language, theme). On phones the columns fold, closed. Product pages show a slim footer (a few links and the bottom bar). Contact and social links: Admin → Home tiles & deals → Footer & contact.
  - Email updates: every new customer account (sign-up or checkout) gets emails about new stock, price drops on wishlist items and offers from the start; the form says so, and My account → Messages from shops turns them off. Order updates and invoices always come. There is no separate "Offers by email" box.
  - The "NUMIS" word in the brand name is always readable: white on Luxury Editorial's green footer (light look) and in the Midnight theme's dark header; a browser test checks its contrast in every theme's header, footer and © line.
  - Admin top bar: a **Home** button on every admin page opens the website's home page as customers see it (`/store`), and a **Back** arrow on every page but the dashboard returns to the previous screen (or the page's parent when it was opened directly). On the website, the logo and Home stay on the website and **Dashboard** returns to admin.
  - Shop filters: every product list (Explore, deal pages, collections, wishlist) has Filters and Sort; the Filters panel has Category (when the shop has more than one), partner, price, in-stock and the coin/note details.
  - Product cards and product pages use the plain sans font for every product detail (title, seller, category, grade, year, serial, price, specifications, description, delivery): card titles 15–16 px on two lines cut at a word, page text 16 px or more. The serif is kept for the brand name and page headings. Add / Add-to-cart buttons have a soft shadow in the look's own colour.
  - Every home tile has a short, inviting subtitle under its plain title, in English, Hindi and Hinglish; two lines can take turns slowly. Edit them per tile in Admin → Home tiles & deals → Subtitle (list of the standard lines: `docs/TILE-COPY.md`).
  - The header condenses as you scroll. In the Android app the footer is replaced by a Menu screen (bottom bar → Menu) with the same three groups, contact and bottom bar; `/sitemap` on the website lists every page.
  - Gift tag on products, and a gift-wrap note and message at checkout.
  - **Home banner**: a short banner (about 170 px on phones) with the headline and one "Explore collection" button over a picture, and a slim trust line under it, so the first tiles show on the first screen. Pictures are small AVIF/WebP files, preloaded, with separate phone and computer crops. Admin → Home tiles & deals → Home banner switches to an offer banner with your own pictures, text in 3 languages, a link and dates.
- **For collectors**
  - Products can carry a catalogue number (Pick / KM), condition notes, provenance, and the seller's own "genuine" and "one of a kind" statements (Edit product → Collector details). The shop shows them as the seller's statements; nothing is invented.
  - Filters by type, ruler and metal, besides country, denomination, signatory, year, grade and price.
  - Signed-in shoppers can save a search, keep a wantlist, follow a series and tap "Notify me when similar is listed". New matches and price drops arrive in the account and by email (checked every hour). Account → Saved searches & wantlist.
  - Series pages (`/series/governor/<name>`, `/series/ruler/<name>`): what is in the shops now, the reference list, what you own and miss, and "Complete your set".
  - **My Collection** (Account → My Collection): pieces from delivered orders appear by themselves; add others by hand. Stats, a private notes field and an optional share link that shows no prices. A weekly "Fresh finds" email to those who switch it on.
  - Collector status: Bronze, Silver, Gold by delivered orders or spend, "Verified collector" after the first delivered order, and milestones. Silver and Gold can order new pieces first for a set number of hours (Admin → Home tiles & deals → Early access; 0 = off).
  - Make an offer on products where the seller switched on "Takes offers": the seller accepts, counters or declines (Sales → Offers & questions); an accepted price works for 2 days, for one piece. Product questions and answers, and a glossary (`/glossary`).
- **Calm home and clear feedback**
  - The home shows a few tiles first and "See more (n)" for the rest; only the first 3 tiles on screen move (2 on low-end phones). The banner has a small line above the headline ("Every note and coin holds a memory."), editable in 3 languages in Admin → Home tiles & deals → Home banner. "Sell with us" is one quiet link in the header (and a tile and the footer).
  - Search is the main tool: the empty box shows your recent searches, popular searches and categories; typing shows up to 6 matching pieces with photo and price. Arrow keys and Enter work.
  - One toast system: success, info, warning and error, with Undo / Retry buttons, above the bottom bar, and pausing while you point at it. Errors are read out at once by screen readers, the rest politely. In the Android app, main buttons give a light vibration (needs the new APK).
  - Add to cart, wishlist, removing a piece and Clear cart can be undone for a few seconds. Clear cart asks first. The cart number bumps when it grows.
  - Content-shaped loading placeholders instead of spinners, a warm empty cart, an offline banner ("Back online" when it returns), checkout steps (Cart → Delivery details → Order placed), and ticks on correctly filled boxes.
  - The chat button slides out of the way while you scroll.
  - The assistant wears the 369numis coin logo (the same picture as the sign-in screen and the app's launch screen): on the chat button, in the chat header next to "369 NUMIS", and beside every assistant reply. Small WebP files (64 and 128 px, 3–10 KB), sharp on every phone. The button's label is "369NUMIS — Ask anything". The app shows the same thing.
- **Android launch screen** (app 3.5.0): the system shows the coin on the colour of the shopper's look the instant the app opens; then the coin reveal plays (a gold ring draws on, a light band sweeps across, "369 NUMIS" and the tagline settle beneath) while the shop loads underneath. It goes as soon as the shop is ready, never later than 1.9 s; on a slow network it turns into a skeleton of the home screen instead of keeping the logo. Only on a cold start; still (no motion) when the phone has animations off or battery saver on. Details: [docs/ANDROID.md](docs/ANDROID.md#launch-screen).
  - Seller email and UPI id are no longer in the shop data for visitors who are not signed in (only "UPI accepted").
- **369numis AI Smart Listing** – guided 9 steps (Photos → Enhance → Recognise → Details → Condition → Description & SEO → Price & stock → Preview → Publish), photo studio, collage, bottom-left watermark (originals never changed), "needs verification" for unsure answers, grade and gold/silver, new wording per part, price suggestions only from real sales and listings, duplicate warning, drafts kept on the device, Save as draft, AI Bulk Smart Listing (up to 100 photos → reviewed drafts) and Admin → AI Smart Listing settings. Details: [docs/SMART-LISTING.md](docs/SMART-LISTING.md).
- **Sign-in (Luxury Editorial) and Google sign-in** – the official coin logo on every sign-in screen, the shopper's look (Pearl / Green / Black), a desktop two-column screen and a larger PIN Vault; "Continue with Google" checked on the server, linked by verified email (no duplicate accounts), with an Admin switch. Details: [docs/LOGIN.md](docs/LOGIN.md).
- **369 AI Smart Listing – photo gallery** (Add / Edit product)
  - Add many photos at once: Gallery (multi-select, also in the app), Camera, or drag and drop; add more in several goes, up to 10 per product.
  - Thumbnail grid: move earlier / later (buttons, keyboard), make cover, remove, tag Front / Back / Detail; each photo shows its upload progress, a tick, or an error with Retry (a retry never makes a duplicate).
  - The AI reads up to 6 photos together (cover first, then front, back, detail) and fills the form; filled fields are listed under "AI-suggested – review before publishing" and each can be cleared. It never publishes, leaves a field empty when unsure, and if AI is off or fails the photos stay and the form is filled by hand.
  - Server checks: JPG/PNG/WebP only, checked by the file's own bytes (an SVG or script renamed .jpg is refused), size limits per photo and per request, at most 6 photos per AI read, 30 files per product plus the plan's photo limit. GPS and camera details are removed from uploads; the photo itself is stored as taken (not re-encoded), as asked earlier, and screen-size copies are made from it.
- **Agent-friendly**: `/llms.txt`, `/llms-full.txt`, Organization / WebSite + SearchAction / Product / Breadcrumb structured data, and 4 read-only WebMCP tools for in-browser AI agents (details: [docs/SEO.md](docs/SEO.md)).
- **"369NUMIS — Ask anything" assistant** (details: [docs/ASSISTANT.md](docs/ASSISTANT.md))
  - Store answers come only from real data: the products in the shops (price, grade, stock, collections), the delivery, payment and return rules the cart uses, and, for a signed-in shopper, their own orders. It never shows a seller's email, UPI id or phone, or anyone else's orders.
  - Product search with filters: "British India notes under ₹1000", "which Deshmukh notes do you have?", "1000 se kam ke notes dikhao". Results come as product cards (photo, price, grade, stock) with a link to each piece.
  - Collector questions (grading, proof, fancy and star notes, reading a note, signatories, mint marks, care, cleaning, starting out, British India and Republic India history, Pick/KM numbers, errors) come from a built-in guide, labelled "Collector's guide". It never gives a valuation or says a piece is genuine; those questions go to WhatsApp support or the team.
  - Replies in English, Hindi or Hinglish, as the shopper writes. Starter prompts in two groups (Store help / Learn), replies stream in, each says where it came from (From our store / Collector's guide / From the team), every answer ends with a next step, and signed-in shoppers get their chat back on any device.
  - When an AI service is set up (Admin → AI), it words the answers from the same data; every product, ₹ amount, email and phone in its reply is checked, and a reply that fails is replaced by the built-in answer. Without one, the built-in answers work on their own.
  - Platform admin → Assistant: questions it could not answer (turn one into an answer in one step), your own answers in 3 languages (used before the built-in guide), the built-in guide, AI on/off, WhatsApp support number, and "Try it".
- **One brand name everywhere**: "369 NUMIS" (two-tone, Cormorant Garamond 700, letter-spaced) is one shared component in the header, footer, sign-in, account, help guide, app menu, chat, 404 page, emails, invoice and provenance PDFs, and the Android splash screen. Fonts and sizes come from one set of type tokens (`web/src/type.css`); the two main fonts are preloaded and swap in without moving the page.
- **Feedback from shoppers**: "Give feedback" in the account menu, the footer and the app menu (problem, suggestion or other, with an optional screenshot). An occasional "How's your experience?" card (at most once in 30 days, after the 3rd visit, never in the cart or checkout). A one-tap rating on delivered orders with links to review the pieces. Read them in Platform admin → Feedback (filters, private note, close / reopen). No IP addresses are stored; deleting an account removes the name and screenshots.
- **Reviews**: 1–5 stars and text on each product. A buyer's review shows at once with "Verified purchase"; others wait for the seller. One per person per product, editable. Sellers approve, hide and reply (Marketing → Reviews). Ratings show on cards and help the home page ranking.
- **Email**: presets for Resend, Brevo, ZeptoMail and Amazon SES; retries and a queue; a log; bounce and spam-complaint handling; a "Check my domain" button. DNS steps: [docs/EMAIL-DNS.md](docs/EMAIL-DNS.md).
- **User guide**: [docs/369numis-User-Guide.pdf](docs/369numis-User-Guide.pdf) (Hinglish), also under **More → User guide** in the app. Rebuild it with `cd server && node ../docs/guide/build-guide.js`.

## Development

```bash
cd server && npm install && npm start
```

```bash
cd web && npm install && npm run dev
```

```bash
cd server && DB_PASSWORD=... npm test
```

```bash
cd server && DB_PASSWORD=... node test/e2e/pages.js
```

`cd web && npm run build` writes the web app into `server/public/`, which is committed so the server needs no build step.

- Run the server and the web app with the first two commands. `npm run dev` opens the web app on :5173 and proxies `/api` to :5310.
- `npm test` runs the API tests against a local PostgreSQL.
- `node test/e2e/pages.js` is the browser test of every page; `node test/e2e/items.js` tests the filter menu, the table and delete.

Android: see [docs/ANDROID.md](docs/ANDROID.md). Security notes: [docs/SECURITY.md](docs/SECURITY.md).
