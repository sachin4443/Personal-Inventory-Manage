# Security Design

## Threat model
A single owner keeps a private inventory. Invited people may see **only** what the owner shares, with exactly the permissions granted. Attackers may be: strangers who find the web-app URL, invited users trying to see more than they were given, or someone who obtained a share/invite link.

## Identity — never trusted from the browser
The web app runs as the owner ("Execute as: Me"), so `Session.getActiveUser()` is empty for most visitors and cannot be the only check. Identity is proven by one of:

| Method | Proof | Notes |
|---|---|---|
| Email OTP | 6-digit code mailed to the address | 10 min TTL, single use, 5 attempts → 15 min lockout, 5 sends/hour/email, 60/hour global. Stored as an HMAC. Same response for known and unknown emails. |
| Google account | `Session.getActiveUser()` filled in **by Google** | Works for the owner and same-domain Workspace users. |
| Google ID token | Google Identity Services credential | Verified server-side: issuer, `aud` = owner's client ID, expiry, `email_verified`. |

Every method then requires the email to be the owner or an **active/invited (unexpired)** user. A successful proof yields a random 244-bit session token; only `HMAC(secret, token)` is stored (Sessions sheet + CacheService).

On **every** protected call `apiCall` re-validates the session (expiry 8–12 h, 2 h idle), re-reads the user's status and their `sessionEpoch`, and checks the global epoch. Deactivation, revocation, "sign out everywhere" and restore therefore take effect on the very next request.

## Authorisation
- One browser entry point: `apiCall({token, action, args})` with a fixed route table. Each route is `public`, `user` or `owner`.
- Item-level checks happen inside the handlers (`requireItemPerm_`). They use the union of the caller's active, unexpired shares, recomputed from the Shares sheet on each request. Collections and albums resolve dynamically, so removing an item from them removes access.
- Six independent permissions: `viewDetails, viewImages, downloadImages, viewDocs, downloadDocs, edit`.
- Shared users never receive: purchase cost, average cost, profit, purchases, sales, storage location, private notes, Drive file IDs or URLs.
- `edit` lets a shared user change only `country, denomination, yearSeries, title, serialRef, grade`. Any other field is refused and logged. Edits use optimistic version checks and are re-authorised under the lock.
- Apps Script exposes every top-level function without a trailing `_` to `google.script.run`. The only public functions are `doGet`, `apiCall`, `setupApp`, `showStatus`, `signOutEveryone`, `runSelfTest` and `scheduledBackup`. Each non-API one verifies that Google reports the active user as the owner (`scheduledBackup` alternatively requires a genuine trigger ID). An automated test enforces this list.

## Drive & data ownership
- All data lives in the owner's Sheets/Drive. Folders and files are created **PRIVATE**. The code never calls `setSharing(ANYONE…)`, `addViewer` or `addEditor`.
- Files are streamed through the script after a permission check: *view* gets a ≤1000 px rendition (images) or inline PDF; *download* gets the original. The owner's OAuth token is used server-side only to fetch renditions and is never returned.
- Uploads: type allow-list, magic-byte check for images, 10 MB limit.
- **Settings → Check Drive privacy** (and `runSelfTest`) audits every app folder and file. "Re-apply private sharing" fixes drift.
- Honest limitation: anything displayed in a browser can be screenshotted. "View only" prevents downloading the original file, not screen capture.

## Links & tokens
- Invite tokens and share tokens: 256-bit hex from two v4 UUIDs (Java `SecureRandom`).
- Invite tokens are stored only as HMACs, are single use and expire (default 7 days).
- Share tokens only *point to* a share. Access still requires the bound grantee to be signed in, so a forwarded link is useless to anyone else.

## Public catalogue links (v1.1)
A public link is a deliberate exception to the rule above. It is for selling: **anyone who has the link can view it without signing in**. It is designed so that a leaked link exposes nothing beyond what you chose to show.

- **Token.** 256-bit, unguessable, `?pub=<64 hex>`. Unknown, malformed, revoked and expired tokens all get the same "not available" answer.
- **Scope.** One item, selected items, a collection or an album. Collection and album links follow later changes. Deleted items disappear from the link.
- **Fields.** The server returns only a whitelist: `PUBLIC_ITEM_FIELDS` (ID, category, country, denomination, year, title, serial/ref, grade). Optionally it also returns the selling price, availability and **image previews** (≤1000 px renditions streamed by the server).
- **Never returned:** purchase cost, average cost, profit, sales, buyers, notes, storage location, documents, original files, Drive IDs or links, and anything about other items.
- **Image requests are checked.** Each request must be an image of an item covered by that link.
- **Revocation and expiry.** You can revoke a link instantly (Sharing page) and give it an expiry date.
- **Rate limits.** Each link is limited to 600 requests per hour, and all public traffic together to 5000 per hour.
- **Logging.** Every view and every denied attempt is logged (`public.view`, `public.image`). The owner sees a view count per link.
- **Owner-only.** Only the owner can create or revoke links (`publicLinks.*`), and the server checks this.
- **Email shares are unchanged.** A public token never grants `shared.*` access.

## Invoices, bulk delete and share (v1.1)
- **Owner-only.** Invoices (`invoices.*`) and bulk delete (`items.bulkDelete*`) are owner-only on the server.
- **Invoices are snapshots.** Each invoice is stored with a permanent number. Editing a sale does not change an issued invoice; re-issuing cancels the old number and gives a new one. Invoice PDFs are generated on demand and are not stored in Drive.
- **Bulk delete** is a soft delete under the script lock. Items that have purchases or sales are skipped unless you explicitly include them. Every bulk delete is logged.
- **Sharing on Android.** The app writes the file to its private cache (`cache/share`, cleaned on start and after an hour). It hands the file over through its FileProvider with a one-time read grant, using Android's share sheet or WhatsApp. Files a shared user may only *view* never get a share button.

## Integrity
- `LockService` script lock around every write. Data is re-read after acquiring the lock. Import commits are re-validated on the server.
- Formula injection: text starting with `= + - @` is written as a literal (apostrophe prefix) to Sheets and CSV exports.
- Frontend renders all data with `textContent`; no `innerHTML`. A test enforces this.
- The web app refuses framing by other sites (`XFrameOptionsMode.DEFAULT`).
- Errors returned to the browser carry a code and a safe message. Stack traces go only to the owner's execution log.

## Logs, backup & restore
- AccessLog: logins, OTP requests/failures, every write, share changes, file views/downloads, reports, imports, backups and every denial. Trimmed to 50 000 rows.
- Daily backup: spreadsheet copy + metadata JSON + file-reference JSON (with a missing-file check), retention N.
- Restore needs a server-issued, single-use, session-bound confirmation token plus typing `RESTORE`. A safety backup is taken first. Sessions are never restored. Users/Shares are restored only if explicitly ticked, so revoked access cannot quietly come back. Everyone is signed out afterwards. Only files inside the private Backups folder can be restored.
