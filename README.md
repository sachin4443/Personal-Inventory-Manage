# Seetaram Hisab

<img src="branding/seetaram-hisab-logo-1024.png" alt="Seetaram Hisab" width="220">

*Formerly "Personal Inventory" / "Seetaram".* The logo (PNG tile at 192, 512 and 1024 px, the full logo with text, and the Android icon preview) is in [`branding/`](branding/).

A single-owner inventory app for Indian & foreign **currency notes and coins**, built entirely on Google infrastructure:
**Google Apps Script** (backend + web app), **Google Sheets** (database), **Google Drive** (images, documents, backups).
No external hosting or database.

- **Private by default.** The owner sees everything. Invited users see only what is shared with them.
- **Granular sharing:** one item, selected items, a collection or an album. Six independent permissions: view details, view images, download images, view documents, download documents, edit. Shares can expire and can be revoked instantly.
- **Identity verified on the server** for every call: email OTP, Google account, or Google ID token. The browser is never trusted.
- Purchases, sales, stock, average cost and profit, calculated exactly like the owner's `Currency_Coin_Inventory.xlsx`.
- Excel (XLSX/XLS) and CSV import with column mapping, duplicate detection, preview and confirmation.
- Reports with CSV, JSON and Google Sheet export. Scheduled backups. Two-step restore. Access log.
- **v1.1:**
  - **Discounts** on purchases and sales, as % or a fixed ₹ amount, with Subtotal − Discount = Payable.
  - **Invoices:** sale invoices and purchase vouchers with permanent numbers, as PDFs you can view, download or share.
  - **WhatsApp / native share** for invoices, documents and item details.
  - **Bulk delete** with a warning for items that have purchases or sales.
  - **Public catalogue links** that anyone can open without signing in, for selling. They show safe fields only.

## Deliverables → files

| # | Deliverable | File(s) |
|---|---|---|
| 1 | Apps Script source | `apps-script/*.js`, `apps-script/appsscript.json` |
| 2 | Frontend HTML/CSS/JS | `apps-script/Index.html`, `Styles.html`, `Client.html`, `Mobile.html` (v1.2 phone layout used by the Android app) |
| 3 | Database initialisation | `apps-script/SetupDatabase.js` (+ `Setup.js` → `setupApp`) |
| 4 | Drive folder creation | `apps-script/SetupDrive.js` |
| 5 | Owner authentication | `apps-script/Auth.js` |
| 6 | Invitation & OTP | `apps-script/Invitations.js` |
| 7 | Item-level sharing | `apps-script/Sharing.js`, `apps-script/Files.js` (permission-checked file serving) |
| 8 | Excel import | `apps-script/Import.js` |
| 9 | Reports | `apps-script/Reports.js` |
| 10 | Backup & restore | `apps-script/Backup.js` |
| 11 | Deployment instructions | `docs/DEPLOYMENT.md` |
| — | Security design | `docs/SECURITY.md` |
| — | Live self-test on your account | `apps-script/SelfTest.js` → `runSelfTest` |
| — | Invoices & public links (v1.1) | `apps-script/Invoices.js`, `apps-script/PublicLinks.js`; schema upgrade in `SetupDatabase.js` → `ensureSchema_` |
| — | Automated tests | `tests/run-tests.js` (backend, 181 checks), `tests/ui-test.js` (browser, 29 checks), `tests/mobile-ui-test.js` (v1.2 phone layout, 15 checks), `tests/android-bridge-test.js` (Android bridge, 28 checks) |
| — | **Android app (Kotlin)** | `android/` → debug APK `dist/SeetaramHisab-1.3.0-debug.apk`; build, signing and device checklist in **[docs/ANDROID.md](docs/ANDROID.md)** |

Other modules: `Config.js` (schema/settings), `Db.js` (Sheets repository), `Security.js` (crypto, locks, validation, logs), `Inventory.js` (items/purchases/sales/collections/albums), `Api.js` (`doGet` + the single `apiCall` router).

## Quick start
1. Create an Apps Script project and copy in `apps-script/` (or use `clasp push`).
2. Run `setupApp` once from the editor.
3. Deploy as a Web app (Execute as: **Me**).
4. Run `runSelfTest` and confirm `ALL PASSED`.

**Updating to v1.3 (Seetaram Hisab, Clear data, Inventory PDF).** Run `tools\update-apps-script.bat` from the new ZIP, or copy all of `apps-script/` (**one new file: `DataReset.js`**) and deploy a **new version** of the same deployment. Then install `dist/SeetaramHisab-1.3.0-debug.apk` for the new icon and splash. On the first request the default name changes to **Seetaram Hisab** (a custom name is kept). New: **More → Clear data** (owner only; choose what to remove, a backup is taken first, type `DELETE` to confirm) and **Export PDF** for the inventory and every report.

**Updating to v1.2 (phone design).** Copy all of `apps-script/` — including the **new `Mobile.html`** — then **Deploy → Manage deployments → ✏ Edit → Version: New version → Deploy**, and install `dist/SeetaramHisab-1.3.0-debug.apk`. No database change. Browsers keep the classic layout (`?ui=mobile` previews the phone one).

**Updating an existing installation to v1.1.**
1. Copy the changed files from `apps-script/`, or run `clasp push`. The changed files are `Config.js`, `Api.js`, `Inventory.js`, `Reports.js`, `Backup.js`, `SetupDatabase.js`, `Client.html` and `Styles.html`, plus the new `Invoices.js` and `PublicLinks.js`.
2. In the editor, choose **Deploy → Manage deployments → ✏ Edit → Version: New version → Deploy**. The URL stays the same.
3. On the first request, the database adds the new columns and sheets by itself. Existing rows and figures are unchanged.
4. Fill in **Settings → Business details**: the invoice header and your WhatsApp number.
5. Open the URL, sign in, and import your workbook.

Full steps: **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)**.

**User guide (Hinglish, with screenshots): [docs/Seetaram-Feature-Guide.pdf](docs/Seetaram-Feature-Guide.pdf)** — every feature step by step, including invoices and WhatsApp sharing.
