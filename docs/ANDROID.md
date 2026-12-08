# Android app (Kotlin)

`android/` is a native Kotlin app for the **existing** Personal Inventory web app.
It uses the same Apps Script backend, Google Sheet and Drive folders. The backend is unchanged and nothing on the server was redeployed.

| | |
|---|---|
| Ready-to-install debug APK | **`dist/SeetaramHisab-1.3.0-debug.apk`** (built output: `android/app/build/outputs/apk/debug/app-debug.apk`) |
| Package | `com.personalinventory.app`, version 1.0.1 (code 2) |
| Android versions | 8.0 (API 26) to 16 (API 36) |
| Web app it connects to | `WEB_APP_URL` in `android/gradle.properties` |

---

## 1. Why WebView + a native bridge (and not a plain WebView)

The source was checked first (`apps-script/Client.html`, `Api.js`, `Auth.js`, `Files.js`) and so was the live deployment. They are identical.

- **Auth.** Email OTP produces a server session token. The browser keeps it in `sessionStorage["pi_session"]`, and every call goes through `google.script.run.apiCall({token, action, args})`.
- **No REST API.** `doGet` serves HTML only. `google.script.run` exists only inside Google's HtmlService page, a cross-origin sandbox iframe on `*-script.googleusercontent.com`.
- **No native client possible.** A native UI cannot call this backend without new server endpoints, and changing the backend was ruled out. So the app hosts the real web UI, where every permission check still runs on the server.

A plain WebView breaks these parts of the app:

| Feature | What the web app does | Plain WebView | Android app |
|---|---|---|---|
| File downloads (originals, CSV/JSON reports, backups) | `<a download href="blob:…">.click()` | Nothing happens | The bridge reads the Blob and sends it to native code in 512 KB chunks. The app saves it to **Downloads/Seetaram** and offers **Open**. |
| Viewing a PDF invoice | `<iframe src="blob:…pdf">` | WebView cannot render PDFs (blank or error) | Opens the **native PDF viewer** (PdfRenderer, pinch-zoom). For view-only shares it is screenshot-protected (`FLAG_SECURE`), has no Share or Save, and the temporary copy is deleted on close. |
| Camera / gallery / PDF upload | `<input type=file accept=…>` | No chooser opens | Offers **Camera**, **Gallery** or **Files**. Asks for camera permission, fixes EXIF rotation and resizes to 2560 px JPEG. HEIC/WebP are converted to JPEG. Files keep their real name and extension, so the server's type checks pass. Excel/CSV import opens the file picker directly. |
| "Copy link" (invites/shares) | `navigator.clipboard` | Often unavailable, so you get a prompt() | Copies to the Android clipboard. |
| Staying signed in | `sessionStorage` (lost when the app is killed) | Must sign in with OTP again every time | The token is kept **encrypted with an Android Keystore AES-GCM key** and restored on start. The server still enforces expiry, idle timeout, revocation and "sign out everywhere". Sign out clears it. |
| Back button | — | Exits the app | Closes dialog, then menu, then item page, then OTP step, then goes to the home page. Press again to exit. |
| "Continue with Google" | Google sign-in | Google blocks sign-in inside embedded WebViews | Hidden in the app. Owner and invited users sign in with the **email code**. |
| target=_blank (e.g. "Open sheet") | New tab | Nothing happens | Opens in the browser. |
| Invite/share links | `?invite=` / `?share=` | — | Tapping the link opens the app (choose "Personal Inventory"). Sharing the link text to the app also works. |

### How the bridge is secured

- `assets/bridge.js` is injected with `WebViewCompat.addDocumentStartJavaScript`, only into `https://*.googleusercontent.com` frames. It also checks for the `-script.googleusercontent.com` suffix itself.
- Messages go through `WebViewCompat.addWebMessageListener`. Native code accepts them only from an HTTPS sub-frame whose host ends with `-script.googleusercontent.com`.
- There is **no `@JavascriptInterface`**, and the bridge exposes no native capability to the page beyond: save this file, show this PDF, copy this text, and remember this session token.
- The bridge never changes an API call, permission or response. Shared users get exactly what the server sends them.

Other protections in the app:

- **Navigation.** Only `https://script.google.com/macros/s/<your deployment>/…` may be the top page. Other HTTPS links open in the browser. `http:`, `file:`, `javascript:` and `intent:` are blocked.
- **Network.** HTTPS only (`network_security_config`: no cleartext, system CAs only). SSL errors are never bypassed. Mixed content is blocked. Safe Browsing is on.
- **Device data.** `allowBackup=false`, and all data is excluded from cloud backup and device transfer.
- **WebView.** File access is off. Remote debugging is enabled only in debug builds.
- **Downloads.** Limited to 25 MB, with sanitised file names.

---

## 2. Verification that was done

| Check | Result |
|---|---|
| `./gradlew assembleDebug` | ✓ APK built |
| JVM unit tests (`./gradlew testDebugUnitTest`): URL policy, invite/public-link parsing, MIME/accept mapping, file-name sanitising, chunk re-assembly, bridge message parsing, share targets | ✓ 22 / 22 |
| Launch tests (Robolectric, simulated Android 15): app start, rotation, invite deep link, PDF viewer with a bad file. Added after 1.0.0 crashed on launch. The simulator has no real WebView, so these cover start-up up to the WebView set-up. | ✓ 3 / 3 |
| Android Lint (`./gradlew lintDebug`) | ✓ 0 errors. The remaining warnings are newer-library notices and style hints. |
| Signed release (`assembleRelease` with a test keystore) | ✓ R8-minified, 1.9 MB, signature verified |
| **Bridge end-to-end** (`node tests/android-bridge-test.js`). Chromium (the same Blink engine as Android WebView) with an Android WebView user agent and phone screen. Uses the exact Apps Script frame layout (top page, cross-origin sandbox iframe, `/blank`, `document.write`), the **real unmodified web app and backend**, and a fake native side. | ✓ 24 / 24 |
| Negative control: the same test with the bridge disabled | ✗ All bridge-dependent checks fail. This proves the test really detects the WebView gaps. |
| Read-only check on the **live deployment** (bridge injected, no OTP sent, nothing written) | ✓ Bridge active in both `…-script.googleusercontent.com` frames. Hooks survive Apps Script's `document.write`. App reports ready. Login form shown with the Google buttons hidden. No JS errors. |

The end-to-end test covers:

- OTP login, including Back from the code step
- adding an item and a purchase
- camera-photo upload
- PDF upload of 2 files, one 1.5 MB (multi-chunk)
- PDF view, with byte-exact PDF delivered to the native viewer and the WebView iframe suppressed
- PDF and image download (byte-exact, with no WebView download)
- report CSV export
- copying an invite link to the clipboard
- sharing with document view
- app restart restoring the session without OTP
- sign-out clearing the stored token
- a stale token falling back to login
- invited user opening the `?invite=` link, signing in with OTP, seeing only the shared item, and getting a PDF view-only (no download button)
- the server refusing owner APIs to the invited user
- Back navigation and the mobile menu
- **v1.1:**
  - sharing a document to WhatsApp, byte-exact through the native share
  - a sale with a ₹ discount and its invoice PDF sent to WhatsApp, to other apps and to the native viewer
  - item details shared as text

The web-app suites pass: backend 179/179, browser 29/29. Both include the v1.1 features.

**Not possible here:** running the APK on a phone or emulator. This build machine has no hardware virtualisation. Please run the checklist in section 5 on a real device once. The parts only a device can show are:

- the system camera app
- the photo picker
- MediaStore saving
- `PdfRenderer`
- the Keystore

---

## 3. Install the debug APK

1. Copy `dist/SeetaramHisab-1.3.0-debug.apk` to the phone, or download it from the GitHub branch.
2. Open it. Allow "Install unknown apps" for your file manager or browser when Android asks.
3. Or install from a computer with USB debugging:

```bash
adb install -r dist/SeetaramHisab-1.3.0-debug.apk
```

The debug APK is signed with a debug key. Use it for testing and personal installs; use a release build (next section) for long-term use or Play Store.

---

## 4. Build in Android Studio, and make a signed release APK

### Open and build
1. Install **Android Studio** (2025.x or newer). It includes JDK 21.
2. **File → Open…** and choose the `android/` folder. Let Gradle sync. It downloads Android SDK 36 if needed.
3. Debug build: **Build → Assemble Project**, or from a terminal:

```bash
cd android
```

```bash
./gradlew assembleDebug
```

The output is `android/app/build/outputs/apk/debug/app-debug.apk`. To run on a connected phone, press the green **Run ▶** button.

### Signed release APK
1. Create your release key **once**, and **keep the .jks file and passwords safe**. Losing them means you can never update the installed app.

```bash
keytool -genkeypair -v -keystore ~/personal-inventory-release.jks -alias personalinventory -keyalg RSA -keysize 4096 -validity 10000
```

2. Create `android/keystore.properties`. It is git-ignored; never commit it.

```properties
storeFile=/home/you/personal-inventory-release.jks
storePassword=your-store-password
keyAlias=personalinventory
keyPassword=your-key-password
```

3. Build the release APK:

```bash
cd android
```

```bash
./gradlew assembleRelease
```

The output is **`android/app/build/outputs/apk/release/app-release.apk`**: signed, R8-minified, about 1.9 MB. For the Play Store, build an App Bundle instead:

```bash
./gradlew bundleRelease
```

The bundle is at `android/app/build/outputs/bundle/release/app-release.aab`.

Alternatively, in Android Studio use **Build → Generate Signed App Bundle / APK…**, choose APK, select the same keystore, and pick **release**.

4. Before installing the release build, **uninstall the debug build** (`adb uninstall com.personalinventory.app`). Android refuses to replace an app signed with a different key.
5. For each new version, raise `versionCode` (and `versionName`) in `android/app/build.gradle.kts`.

### If you redeploy the web app with a NEW deployment
Updating an existing deployment (**Manage deployments → Edit → New version**) keeps the same URL and needs no app change. If you create a *new* deployment, put its `/exec` URL in `android/gradle.properties` (`WEB_APP_URL=…`) and rebuild. The deep-link filter and navigation allow-list follow automatically.

---

## 5. Device test checklist (do once on a real phone)

1. **Owner login.** Open the app, enter the owner email, enter the 6-digit code from Gmail. The Dashboard appears. Press Back on the code screen and you return to the email step.
2. **Stay signed in.** Swipe the app away and reopen it. You are still signed in, with no new code. **Sign out**, reopen, and the login screen shows.
3. **Inventory.** Use ☰ menu → Inventory → **+ Add item**, then save. Open the item, then add **+ Purchase** and **+ Sale**. Check the stock and profit figures. Edit, then delete a test item.
4. **Camera upload.** On an item, under Images, tap **Choose files → Camera**. Allow camera access, take a photo, then **Upload**. The photo appears the right way up.
5. **Gallery upload.** Choose files → Gallery, pick 2 photos, then Upload.
6. **PDF invoice upload.** Under Documents, choose files → Files → pick a PDF → Upload.
7. **View PDF.** Tap **View** on the PDF. The native viewer opens; pinch-zoom works. Back returns to the app.
8. **Download.** Tap **⬇** on the PDF. A "Saved to Downloads" message appears. Tap **Open**, then check the Files app → Downloads/Seetaram.
9. **Reports.** Reports → Export CSV. Then Export to Google Sheet → Open sheet, which opens in Sheets or the browser.
10. **Import.** Import → Choose file → pick your `.xlsx` → Upload & analyse → Preview → Confirm.
11. **Collections & albums.** Create one and add an item.
12. **Invite.** Users & Invitations → Invite (a second email you own) → **Copy link**. Paste it into a note to confirm it was copied.
13. **Invited user.** On a second phone (or after signing out), tap the invite link in the email. Choose **Personal Inventory** if asked "Open with". Sign in with the code. The user sees only what you shared. With *view documents* but not *download documents*, the PDF opens view-only and a screenshot shows black. There is no ⬇ button.
14. **Revoke.** As owner, revoke the share. The invited user loses access on the next action.
15. **Back button.** Opens a dialog, which Back closes. The menu: Back closes it. An item page: Back goes to Inventory, then to the Dashboard, then "Press back again to exit".
16. **Offline.** Turn on airplane mode, then open the app. You get an error screen with **Retry**. Turn airplane mode off, tap Retry, and the app loads.
17. **Rotation.** Rotate the phone on any screen. Nothing reloads.
18. **Discount and invoice (v1.1).** Record a sale with a 10% discount. The form shows Subtotal − Discount = Buyer pays. Tap **🧾 Invoice** → **View PDF**, then **Download PDF**.
19. **WhatsApp (v1.1).** On the invoice, tap **Share / WhatsApp** → **WhatsApp**. WhatsApp opens with the PDF attached and the details as text. Also try **↗** on a document and **WhatsApp** on an item page.
20. **Bulk delete (v1.1).** Inventory → tick two test items plus one with a purchase → **Delete selected…**. A warning lists the linked item. Only the two are deleted.
21. **Public link (v1.1).** Select items → **Public link for selected…** → **Share / WhatsApp**. Open the link on another phone that is not signed in. The catalogue shows photos, price and **Enquire on WhatsApp**, and no cost or notes. Revoke it on the Sharing page; the link then stops working.

---

## 6. Version history

- **1.3.0**: Renamed to **Seetaram Hisab** with the new navy/gold logo (launcher icon, themed icon, splash). Needs web app v1.3 for **Clear data** and **Inventory / report PDF export**.
- **1.2.0**: The app has the new **phone design** (needs web app v1.2 — copy the new `apps-script/Mobile.html` and redeploy).
  - Blue splash screen with the logo, name and tagline.
  - Email OTP login with six code boxes and a 30-second resend timer.
  - Home with stat cards (Total Items, Stock Value, Purchases, Sales), Quick Actions and a bottom bar: Home · Items · Transactions · Reports · More.
  - Items list with photos, search, filters, a ⋮ menu and multi-select (share, public link, delete).
  - Full-screen Add Item, New Purchase (bill by **Camera / Gallery / PDF**) and New Sale, with a sticky **Total Amount** bar.
  - Reports list, Vendors, Customers, Categories and the rest under More.
  - The status bar takes the page's colour. Back follows the app's own screen history. The **Camera** tile opens the camera directly.
  - Browsers keep the classic desktop layout; in the app, More → *Use classic (desktop) layout* switches back.
- **1.1.1**: The app is renamed **Seetaram** and has a new logo.
  - Launcher icon: an adaptive icon with a themed version for Android 13+. The loading screen shows the logo and name.
  - New downloads go to **Downloads/Seetaram**.
  - The package ID is unchanged, so it installs over 1.1.0 and keeps your sign-in.
- **1.1.0**: Native share for the v1.1 web app. Invoices, documents and item details go straight to WhatsApp (or WhatsApp Business), or to any app through the Android share sheet. Public catalogue links (`?pub=`) open in the app. It works with the 1.0 web app too: the share feature just stays unused until the web app is updated. Install it over 1.0.1; it uses the same signing key.
- **1.0.1**: Fixes a crash immediately on opening. The file chooser read the app's package name while the screen was still being constructed (`FileChooser.kt`), which throws on every launch. A launch test now guards against this. Install it over 1.0.0; it uses the same signing key.
- **1.0.0**: First build. It crashed on launch.

If the app still closes on your phone, capture the crash with a USB cable and send it:

```bash
adb logcat -d -b crash
```

## 7. Limitations

- **Google sign-in** ("Continue with my Google account") is hidden in the app because Google blocks sign-in inside embedded WebViews. Email-code sign-in works for the owner and for invited users. The web app in a browser still offers both.
- **Needs internet.** All data lives in your Google Sheet/Drive and permissions are checked live, so there is no offline mode.
- **Google banner.** Apps Script shows its "This application was created by a Google Apps Script user" bar at the top. This is Google's and cannot be removed from a script.google.com app.
- **Downloads on Android 8–9** are saved to the app's own Downloads folder (`Android/data/com.personalinventory.app/files/Download`). Android 10 and newer use the public **Downloads/Seetaram**.
- **Android System WebView.** It must be reasonably current (2021 or newer). The app shows a message if it is too old.

## 8. Source layout

```
android/
  app/build.gradle.kts            build config (reads WEB_APP_URL, optional keystore.properties)
  app/src/main/AndroidManifest.xml permissions (INTERNET, CAMERA), deep links, FileProvider
  app/src/main/assets/bridge.js   the injected web↔native bridge
  app/src/main/java/com/personalinventory/app/
    MainActivity.kt      WebView host: navigation policy, bridge messages, back, errors, deep links
    FileChooser.kt       camera / gallery / files for <input type=file>
    ImageProcessor.kt    EXIF rotation + resize → JPEG
    DownloadSaver.kt     MediaStore Downloads/Seetaram
    PdfViewerActivity.kt native PDF viewer (view-only mode = FLAG_SECURE)
    ZoomRecyclerView.kt  pinch-zoom for the viewer
    TokenStore.kt        Keystore-encrypted session token
    BarBackground.kt     status-bar colour behind the edge-to-edge layout (v1.2)
    UrlPolicy.kt, MimeUtil.kt, ChunkAssembler.kt, BridgeMessage.kt, AppFileProvider.kt, ShareTargets.kt
  app/src/test/…          JVM unit tests
tests/android-bridge-test.js   end-to-end bridge verification against the real web app
dist/SeetaramHisab-1.3.0-debug.apk
```
