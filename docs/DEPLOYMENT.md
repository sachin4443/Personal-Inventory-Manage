# Deployment Guide (step by step)

Everything runs on **your own Google account**: Apps Script (code), Google Sheets (database), Google Drive (images, documents, backups). There is no external server or database.

> Hindi summary: niche ke steps ek baar karne hain. Sab kuch aapke apne Google account mein chalega — koi bahar ka server nahi.

---

## 1. Create the Apps Script project

**Option A — copy & paste (no tools needed)**

1. Go to <https://script.google.com> → **New project**. Rename it e.g. `Personal Inventory`.
2. Project Settings (⚙) → tick **Show "appsscript.json" manifest file in editor**.
3. For every file in `apps-script/`:
   - `*.js` files → **+ → Script**, name it **without** `.js` (e.g. `Config`), paste the contents.
   - `*.html` files → **+ → HTML**, name it exactly `Index`, `Styles`, `Client`.
   - Replace the editor's `appsscript.json` with ours.
   - Order does not matter (the code does not depend on file order), but putting `Config` first is tidy.
4. **Services (+)** → add **Drive API** (identifier `Drive`, version **v3**). The manifest already declares it; this just confirms it. It is needed to convert Excel files during import.

**Option B — clasp (command line)**

```bash
npm install -g @google/clasp
```

```bash
clasp login
```

```bash
clasp create --type standalone --title "Personal Inventory" --rootDir apps-script
```

```bash
clasp push
```

(Or copy `.clasp.json.example` to `.clasp.json`, put your script ID in it, then `clasp push`.)

## 2. Run the setup (database + Drive folders)

1. In the editor choose function **`setupApp`** → **Run**.
2. Google asks for permissions → *Advanced → Go to Personal Inventory (unsafe)* → **Allow**. (It says "unsafe" only because the app is your own, unverified script. It runs as you, on your data.)
3. The execution log shows the database URL and Drive folder URL. It created:
   - `Personal Inventory (Private)/` with `Database/`, `Images/`, `Documents/`, `Backups/`, `Imports/`, `Exports/` — all **private**
   - the database spreadsheet with sheets `Users, Sessions, Items, Purchases, Sales, Collections, Albums, Files, Shares, Lists, AccessLog, BackupLog, Config`
   - a daily backup trigger (02:00 IST)
   - your account as the **owner** (taken from Google, not typed by anyone)

`setupApp` is safe to re-run: it only adds missing sheets/columns.

> Do **not** share the database spreadsheet or any of these folders from Drive. Shared users get access only through the app.

## 3. Deploy the web app

**Deploy → New deployment → Select type: Web app**

| Setting | Value |
|---|---|
| Execute as | **Me** (owner) |
| Who has access | **Anyone** (recommended: invited people can sign in with an email code even without a Google account) — or **Anyone with Google account** |

Click **Deploy** and copy the **Web app URL** (`https://script.google.com/macros/s/…/exec`). This is the URL you open and the one invitation emails link to.

After any code change: **Deploy → Manage deployments → Edit → Version: New version → Deploy** (the URL stays the same).

**Public catalogue links (v1.1)** let people open a view-only catalogue without signing in. They only work if *Who has access* is **Anyone**. With *Anyone with Google account*, a visitor must sign in to Google first; they still see only the catalogue.

### One-click update from Windows (recommended)
Download the repository ZIP (branch `claude/sleepy-cray-ht1ie1`), unzip it, and double-click **`tools\update-apps-script.bat`**. It installs Google's `clasp` tool if needed and asks you to log in with the owner account. Paste the Script ID and your `/exec` URL when asked. It then uploads every file in `apps-script/` and puts a **new version on the same deployment**, so the URL does not change. It needs Node.js (nodejs.org) and **Google Apps Script API: ON** at script.google.com/home/usersettings; the script opens that page for you.

> If the live app still shows **"Personal Inventory"** and has no **Invoices** menu, the deployment still serves old code. Pasting files is not enough: you must also choose Deploy → Manage deployments → ✏ → **Version: New version** → Deploy.

### Upgrading to 1.3 (Seetaram Hisab)
1. Run `tools\update-apps-script.bat` (it uploads every file and deploys a new version), or copy every file in `apps-script/` by hand. **One file is new: `DataReset.js`**. Then **Deploy → Manage deployments → ✏ → Version: New version → Deploy**.
2. On the first request, schema 4 renames the default app name ("Personal Inventory" or "Seetaram") to **Seetaram Hisab**. A custom name is kept. No data changes.
3. Install `dist/SeetaramHisab-1.3.0-debug.apk` over the old app (new launcher icon and splash).

New in 1.3:
- **Clear data** (owner only): More → Clear data in the app, or Settings → Danger zone in a browser. Choose what to remove: items, purchases, sales, invoices, photos/documents, collections, sharing, invited users or the access log. Removing items also removes their purchases, sales, invoices and files. A full backup is taken first by default, and nothing is deleted if it fails. You must type `DELETE`. Drive files go to the Drive trash. Invoice numbering starts again from 0001 after invoices are cleared. Settings, dropdown lists, backups and the owner account are never touched.
- **PDF export**: Items → download icon, Reports → Inventory PDF, or **Export PDF** on any report. The PDF opens the share sheet (WhatsApp / Download).

### Upgrading to 1.2 (phone design for the Android app)
1. Copy every file in `apps-script/` into the project (or `clasp push`). **One file is new: `Mobile.html`** (HTML file, name `Mobile`). `Index.html`, `Client.html`, `Styles.html`, `Inventory.js`, `Api.js` and `Config.js` changed.
2. **Deploy → Manage deployments → ✏ → Version: New version → Deploy** (same URL).
3. Install the latest APK (now `dist/SeetaramHisab-1.3.0-debug.apk`) over the old app. There is no database change in 1.2.

The phone layout is used automatically inside the Android app. Browsers keep the classic layout; to preview the phone layout in a browser, add `?ui=mobile` to the web-app URL (`?ui=classic` goes back).

### Upgrading from 1.0 to 1.1 (Seetaram 1.1.1)
The app name changes to **Seetaram** automatically when the old default name "Personal Inventory" is still set. A custom name you chose yourself is kept; you can change it any time in Settings → App name. Existing Drive folders and the database spreadsheet keep their names, because the app finds them by ID.

1. Copy every file in `apps-script/` into the project, replacing the old ones, or run `clasp push`. Two files are new: `Invoices.js` and `PublicLinks.js`.
2. Choose **Deploy → Manage deployments → ✏ → Version: New version → Deploy**. Do **not** create a new deployment, or the URL (and the Android app's URL) would change.
3. Open the app. On the first request it adds the new sheet columns (`discountType`, `discountValue` and `discount` on Purchases and Sales) and the new sheets (`Invoices` and `PublicLinks`). Nothing existing is changed or recalculated. Rows without a discount give exactly the same figures as before.
4. Go to **Settings & Security → Business details** and enter the shop name, address, phone, GSTIN (optional) and **WhatsApp number with country code** (e.g. `919876543210`).
5. Optional: run `runSelfTest` again.

## 4. Verify on your real Google account (required)

1. In the editor run **`runSelfTest`**. It creates a temporary item, image and test user (`you+inventory-selftest@…`, no email is sent), then checks: private by default, owner-only functions, all six share permissions, expiry, instant revocation, deactivation, token spoofing and Drive privacy. Then it cleans up. The log must end with **`ALL PASSED`**.
2. Open the web-app URL → enter your email → enter the 6-digit code from your inbox (or click **Continue with my Google account**).
3. Settings & Security → **Check Drive privacy** → it must say *all private*.
4. Real invited-user test: invite a second email address you own → open the invitation email in another browser/incognito → verify with the code → you should see **nothing** until you share something → share one item → it appears → revoke → it disappears on refresh.

## 5. Import your existing inventory (Currency_Coin_Inventory.xlsx)

1. **Import (Excel/CSV)** → choose your `.xlsx` → **Upload & analyse**.
2. Sheet **Inventory** is detected automatically; the columns (Item ID, Category, Country, Denomination, Year / Series, Item Title, Serial No., Grade, Selling Price, Storage Location, Notes) are mapped for you. Calculated columns (stock, avg cost, status…) are ignored — the app recalculates them with the same formulas.
3. **Preview** shows new rows, duplicates and errors → **Confirm import**.
4. Click **Import another sheet from this file** → Purchases → preview → confirm; then Sales.
5. **Finish** deletes the uploaded copy.

> The file you shared is currently an empty template (no data rows yet). You can fill it in Excel and import it, or enter items directly in the app. Pictures inserted *inside* Excel cells cannot be extracted; upload them on each item's page (Images).

## 6. Optional: Google Sign-In for people outside your domain

"Continue with my Google account" works for you (the owner) and for users in the same Google Workspace domain. For other Google accounts you can enable Google Identity Services:

1. Google Cloud Console → APIs & Services → Credentials → **Create OAuth client ID** → *Web application*.
2. Authorized JavaScript origins: add `https://script.google.com` and the `https://*.googleusercontent.com` origin your web app runs in. To find it, open the web app → browser dev tools → the inner iframe's origin, e.g. `https://n-abc123-0lu-script.googleusercontent.com`.
3. Paste the client ID into **Settings & Security → Google Sign-In OAuth client ID**.

The server verifies every Google ID token (issuer, audience = your client ID, expiry, verified email) and only lets in invited or active users. Email OTP always remains available as the fallback.

## 7. Day-to-day

| Task | Where |
|---|---|
| Invite / deactivate / revoke people | Users & Invitations |
| Share an item, several items, a collection or an album | Inventory (select → Share), item page, Collections & Albums, or Sharing |
| Change or revoke a share | Sharing |
| See who accessed what | Access Log |
| Backups / restore | Backup & Restore |
| Emergency: kill every session | Settings → Sign out all sessions, or run `signOutEveryone` in the editor |
| Discount on a purchase / sale | The Discount fields in the purchase / sale form (none, %, or ₹ fixed) |
| Invoice / purchase voucher PDF | 🧾 Invoice button on a sale or purchase row, or the **Invoices** page |
| Send an invoice, document or item on WhatsApp | **Share / WhatsApp** (invoice), **↗** (document), **WhatsApp** (item page) |
| Delete many items | Inventory → tick items (or *Select all shown*) → **Delete selected…** |
| Public catalogue for selling | Inventory → select → **Public link for selected…**, item page → **Public link…**, or Sharing → **+ New public link** |

## Quotas to know (free Gmail account)

- Email: ~100 recipients/day (OTP codes + invitations).
- Script runtime: 6 min per call; uploads are limited to 10 MB per file, imports to 20 MB.
- Triggers: 90 min/day total — the daily backup uses a few seconds.

## Running the automated tests locally (optional)

```bash
cd tests && npm install
```

```bash
node run-tests.js
```

```bash
node ui-test.js
```

`run-tests.js` executes the real Apps Script code against an in-memory emulation of Google services (177 checks). `ui-test.js` drives the real HTML frontend in Chromium as the owner and as an invited user (29 checks, screenshots in `tests/output/`). They complement — not replace — `runSelfTest` on your real account.
