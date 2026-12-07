# Personal Inventory — private owner + selected sharing

A single-owner inventory app for Indian & foreign **currency notes and coins**, built entirely on Google infrastructure:
**Google Apps Script** (backend + web app), **Google Sheets** (database), **Google Drive** (images, documents, backups).
No external hosting or database.

- **Private by default.** The owner sees everything. Invited users see only what is shared with them.
- **Granular sharing:** one item, selected items, a collection or an album. Six independent permissions: view details, view images, download images, view documents, download documents, edit. Shares can expire and can be revoked instantly.
- **Identity verified on the server** for every call: email OTP, Google account, or Google ID token. The browser is never trusted.
- Purchases, sales, stock, average cost and profit, calculated exactly like the owner's `Currency_Coin_Inventory.xlsx`.
- Excel (XLSX/XLS) and CSV import with column mapping, duplicate detection, preview and confirmation.
- Reports with CSV, JSON and Google Sheet export. Scheduled backups. Two-step restore. Access log.

## Deliverables → files

| # | Deliverable | File(s) |
|---|---|---|
| 1 | Apps Script source | `apps-script/*.js`, `apps-script/appsscript.json` |
| 2 | Frontend HTML/CSS/JS | `apps-script/Index.html`, `Styles.html`, `Client.html` |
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
| — | Automated tests | `tests/run-tests.js` (backend, 142 checks), `tests/ui-test.js` (browser, 19 checks), `tests/android-bridge-test.js` (Android bridge, 21 checks) |
| — | **Android app (Kotlin)** | `android/` → debug APK `dist/PersonalInventory-1.0.0-debug.apk`; build, signing and device checklist in **[docs/ANDROID.md](docs/ANDROID.md)** |

Other modules: `Config.js` (schema/settings), `Db.js` (Sheets repository), `Security.js` (crypto, locks, validation, logs), `Inventory.js` (items/purchases/sales/collections/albums), `Api.js` (`doGet` + the single `apiCall` router).

## Quick start
1. Create an Apps Script project and copy in `apps-script/` (or use `clasp push`).
2. Run `setupApp` once from the editor.
3. Deploy as a Web app (Execute as: **Me**).
4. Run `runSelfTest` and confirm `ALL PASSED`.
5. Open the URL, sign in, and import your workbook.

Full steps: **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)**.
