# Seetaram Hisab / सीताराम हिसाब

Inventory, purchases, sales, khata (customer and vendor balances), expenses and reminders for a shop or small business. It works in any browser on a phone or computer, and as an Android app.

**Live address:** https://seetaramhisab.panditbazar.com

| Part | Folder | Technology |
|---|---|---|
| Server (API, PDFs, emails, backups) | `server/` | Node.js 20+, Express, PostgreSQL |
| Web app (phone and desktop layout) | `web/` → built into `server/public/` | React 18, Vite |
| Android app | `android/` → `dist/SeetaramHisab-2.0.0.apk` | Kotlin, WebView, fingerprint (BiometricPrompt) |
| Windows server setup | `install-server.bat`, `deploy/windows/install.ps1` | IIS (URL Rewrite + ARR), win-acme SSL |

## Install on the Windows server

1. Copy this project to the server (git clone, or download the ZIP of the branch and unzip it).
2. Right-click **`install-server.bat`** and choose **Run as administrator**.
3. On the first run it asks for:
   - the PostgreSQL password, and
   - the Gmail address and app password used to send sign-in codes. You can skip this and fill it in later under **Admin → Email**.

   These are saved only on the server in `C:\SeetaramHisab\config.env`. They are never put in git.
4. Open https://seetaramhisab.panditbazar.com and **register**. The first person who registers becomes the **admin**.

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
  - Active / inactive / delete, one at a time or for many items together.
  - Stock adjustments, and public catalogue links you can share with customers.
- **Excel / CSV import and export**
  - Items (the NUMISPRO template), customers & vendors, and expenses.
  - The file is checked first, with a preview and the errors by row. Existing rows are skipped or updated.
- **Online shop**
  - The website's home page is the online shop: all published items with search, categories and sort, and a Login button for staff and customers. The Android app still opens on login. **Admin → Website home page** picks which shop is shown, or turns this off.
  - Each item is **Published** (default) or **Private**; private items never show on the website. Set it per item or for many items at once in Items.
  - Each business gets a shop link. Sharing a product on WhatsApp sends its photo and the product link.
  - A product link opens the shop with that product on top: one or two photos are shown whole with no swiping or scrolling, tap to zoom. Customers can select many products to order together.
  - Customers sign up with just name, mobile and email (no code), and can set a PIN later to sign in again.
  - An order waits for the business. Under **More → Online orders** the business makes the invoice (GST as CGST + SGST, IGST or tax, delivery charge, discount), previews it, generates it and publishes it. Only then does the customer see it in **My orders** and get the PDF by email.
  - Invoices can be edited (and published again), shared, downloaded or deleted. Orders are then shipped, delivered or cancelled.
  - Link previews show the product photo, name and price.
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
  - Choose a theme and colours.
  - Set up email (SMTP) and send a test email.
  - Set sign-in rules, and manage users and system info.
  - **Website analytics**: visitors, visits, page views, registrations, shop orders, where visitors came from and the most viewed products.
- **User guide**: [docs/Seetaram-Hisab-User-Guide.pdf](docs/Seetaram-Hisab-User-Guide.pdf) (Hinglish), also under **More → User guide** in the app. Rebuild it with `cd server && node ../docs/guide/build-guide.js`.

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
- `node test/e2e/pages.js` is the browser test of every page.

Android: see [docs/ANDROID.md](docs/ANDROID.md). Security notes: [docs/SECURITY.md](docs/SECURITY.md).
