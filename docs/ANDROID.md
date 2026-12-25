# Android app

| | |
|---|---|
| APK to install | **`dist/369numis-3.5.0.apk`**. It can also be downloaded at `https://369numis.shop/download/android`. |
| Package | `com.personalinventory.app`, version 3.4.0 (code 17), name **369numis**. It installs over the old app (same signing key), no uninstall needed. |
| Android versions | 8.0 (API 26) to 16 (API 36). Fingerprint needs a phone with a fingerprint sensor. |
| Server it opens | `APP_URL` in `android/gradle.properties` (`https://369numis.shop`) |

## Install

1. Copy the APK to the phone, or open the download link on the phone.
2. Tap the file and allow **Install unknown apps** for your browser or file manager when Android asks.
3. Open **369numis** and sign in with the email code.
4. Go to **More → Sign-in & security → Fingerprint on this phone → Turn on**. From then on, sign in with your fingerprint.

## What the app adds to the website

The app shows the same web app as the browser, so all data and permission checks stay on the server. Through `assets/bridge.js` (`window.SHNative`) it also adds:

| Feature | How |
|---|---|
| **Fingerprint sign-in** | <ul><li>The server gives this phone a device id and a random secret: `POST /api/auth/device/register`.</li><li>The secret is encrypted with an **Android Keystore AES-GCM key that works only after a fingerprint check** (BiometricPrompt, BIOMETRIC_STRONG). The key becomes invalid if a new fingerprint is added to the phone.</li><li>To sign in, the fingerprint unlocks the secret and the app sends it to `POST /api/auth/device/login`.</li><li>Removing the device in Sign-in & security, or signing out everywhere, ends it on the server.</li></ul> |
| **Reminder notifications** | The web app sends the upcoming reminders to the app, which schedules them with AlarmManager. They are scheduled again after the phone restarts. Tapping a notification opens Reminders. On Android 13+ the app asks for notification permission once. |
| **Invoice/report PDFs** | Opened in the built-in PDF viewer (pinch zoom), with **Share** and **Open with**. |
| **Save files** | CSV, PDF and backup files go to **Downloads/369numis**. |
| **Share / WhatsApp** | Files and messages open WhatsApp (or WhatsApp Business) directly, or the share sheet. Sharing a product sends its photo with the name, price and the shop product link as the caption. This works with the existing APK: no new build is needed. |
| **Photos** | Camera, gallery or files when adding item or bill photos. Images are rotated correctly and resized. |
| **Photograph products offline** (3.3.0) | Items → **Photograph products**, or **Photograph products offline** on the "no internet" screen. A CameraX screen shows a box for the item; after each photo (front, then back or "No back photo") the phone checks it: too dark, blurry, glare, or item not in the box – with **Retake** or **Use anyway**. The checks use a small copy; the saved photo is the camera's original, unchanged. Optional type, name and notes, then **Save draft**. Drafts are kept in the app's private storage (`drafts.db` + photo files) and uploaded by WorkManager when the phone is online: first the product (`clientKey` = draft id, so a retry never makes a second product), then each photo (`uploadKey` = draft id + photo number). Network errors and server errors wait for the next try; a signed-out app waits for sign-in; anything the server refuses (code already used, product limit, product deleted…) becomes a **conflict** with the server's reason, shown on the camera screen ("N need attention") with **Retry** or **Discard** – never merged or changed silently. Uploaded drafts are removed from the phone. |
| **Scan QR labels** (3.4.0) | Items → **Scan a label** opens a camera screen that reads one QR label and opens that product (staff) – a typed product ID searches instead. In a stock-take, **Scan with the phone camera** reads labels one after another: each scan is saved on the phone at once (`scans.db`, beep + vibration, "already scanned" warning for the same label in that stock-take) and sent to the server with its own `clientKey`, so a resent scan is kept once. Without signal the scans wait and WorkManager sends them when the phone is online (same job as offline drafts). The server's answer (found, not expected here, sold but here, unknown label) is shown when it arrives; **Add count** asks the number of pieces for a quantity item; **Type ID** adds a scan by hand. A scan the server refuses (e.g. the stock-take was finished meanwhile) stays with the server's reason. QR reading uses Google ML Kit barcode scanning with the model inside the app (free, no internet). From 3.4.0 the APK holds only the ARM code that phones use (arm64-v8a, armeabi-v7a), so it does not install on x86 emulators; the APK is about 12 MB (3.3.0: 8.8 MB). |
| **Back button** | Closes the open window first, then goes back a page. On the home screen, press it twice to exit. |
| **Status bar** | Its colour follows the theme chosen in Admin. |
| **Links** | `https://369numis.shop/...` links (for example a catalogue link) can open in the app. Every other site opens in the phone's browser or app. |

Security:

- `bridge.js` is injected only into pages of the app's own domain (main frame, HTTPS).
- Native code checks the origin of every message again.
- Only HTTPS is allowed, only system certificate authorities are trusted, and certificate errors are never ignored.

## Launch screen

Two stages, both in the colours of the look the shopper used last (Pearl White, Royal Green or Luxury Black, or the nearest of them for other skins):

1. **System splash** (instant, before any app code runs): the coin logo on the look's background. Android 12+ uses the system SplashScreen (theme `Theme.PersonalInventory.Starting`, values-v31); Android 8–11 use the same picture as the window background. On Android 13+ the app tells the system which look to use for the next start (`setSplashScreenTheme`). **Android 8–12 always start on Pearl White** (the default look) for that first instant, because the system reads the colour before the app can choose; stage 2 switches to the right colours straight after.
2. **Coin reveal** (`SplashController.kt`), drawn natively over the WebView while the shop, its theme, language and first data load underneath: the coin stays exactly where stage 1 put it; a thin gold ring draws around it (0.7 s), a soft light band sweeps across (from 0.35 s), the "369 NUMIS" wordmark settles beneath (from 0.45 s), the tagline fades in (from 0.75 s), and the coin gives one gentle shine (1.1–1.5 s). Only alpha, transform and one canvas arc move.

When it goes:
- the moment the web app reports its first screen (bridge.js `app-ready`), with a 0.22 s fade. It never waits for the animation to finish;
- at **1.9 s** at the latest: if the page has painted it fades out, otherwise it turns into a skeleton of the home screen (header, search, banner, tiles in the look's colours) until the page paints;
- at once if the error screen is needed.

Only on a cold start. Coming back to the app (warm resume) shows nothing; a screen rebuilt by the system (rotation, dark-mode switch) shows the still logo while the page reloads. Links opened later (from a notification, Retry) use the thin progress bar.

With animations turned off in the phone's settings, or battery saver on, the same logo and colours show still, with no fade.

How the colours reach the app: bridge.js reads the page's background, gold and text colours (`--g-bg`, `--g-gold`, `--g-text`, else the page's own colours) and the look name, once the shop is ready and whenever the look changes, and sends them to the app, which keeps them on the phone (`SplashPalette.kt`, unit-tested, colours must be `#RRGGBB`).

Files: `res/drawable-nodpi/splash_coin.webp` (512 px, 79 KB, made by `branding/make_coin_sizes.py`), `splash_wordmark.png` / `splash_wordmark_light.png` (`branding/make_splash_wordmark.js`, the site's own font), `res/drawable/splash_icon.xml` and `splash_window_*.xml` reuse the coin. The APK grew by about 12 KB.

Preview (drawn from the same pictures, sizes and timings; not a phone recording): `docs/splash-reveal-frames.png` (0, 0.35, 0.7, 1.0, 1.6 s, Luxury Black) and `docs/splash-3-looks.png`.

## Build

```bash
cd android
```

```bash
./gradlew testDebugUnitTest assembleDebug
```

```bash
./gradlew assembleRelease
```

- `testDebugUnitTest assembleDebug` runs the unit tests and writes `app/build/outputs/apk/debug/app-debug.apk`.
- `assembleRelease` makes a signed release build. It needs `android/keystore.properties` (storeFile, storePassword, keyAlias, keyPassword). Never commit that file or the keystore.

### Which key signs the app today (important)

Up to 3.3.0 the APK has been signed with the **Android debug key of the build machine** (certificate SHA-256
`2c:ed:54:21:1b:02:c1:f7:51:21:5d:b7:99:6e:74:e1:f3:c6:16:1a:70:09:e5:b8:69:3e:73:e0:e3:fe:87:7d`). That key lives only on
the machine that built it. If it is lost, the next APK will not install over the old one. Two ways out:
1. **Keep it:** copy `~/.android/debug.keystore` from the build machine to a safe place now (password `android`, alias
   `androiddebugkey`), and build future versions with it.
2. **Move to your own release key (recommended for a long-lived app):** make a new keystore, build with
   `android/keystore.properties`; phones then have to uninstall the old app once and install the new one
   (fingerprint sign-in has to be set up again on each phone).

### Back up the signing key (do this once, today)

Every update must be signed with **the same key**. If the keystore file or its passwords are lost, phones cannot
install updates over the old app: everyone would have to uninstall (losing their sign-in on that phone) and install a
new app. There is no way to recover a lost key.

1. Find the keystore file named in `android/keystore.properties` (`storeFile`) and the two passwords in that file.
2. Copy the keystore file to **two** places that are not this computer, for example an encrypted USB stick kept at
   home and a password manager or private cloud folder that supports file attachments.
3. Store the store password, key alias and key password in the password manager (not in the same folder as the file).
4. Write down where the copies are, and who else (one trusted person) can reach them.
5. Once a year, check that a copy still opens:
   ```bash
   keytool -list -v -keystore /path/to/your.keystore
   ```
   It asks for the store password and shows the SHA-256 fingerprint of the key. It must match the fingerprint of the
   APK on the server (`apksigner verify --print-certs 369numis-x.y.z.apk`).

Never email the keystore, never put it in the project folder, Git, WhatsApp or a shared drive.

### Publishing a new version

1. Raise `versionCode` and `versionName` in `android/app/build.gradle.kts`.
2. Build the signed release, then copy it to the server as `369numis.apk` (and its name into `369numis-apk.txt`, for
   example `369numis-3.2.4.apk`) – `install-server.bat` does this when the APK is in `dist/`.
3. The download page (`/app`) then shows the new version, size, release date, minimum Android and the file's SHA-256.
   People with an older app see "New app version … is ready" with an Update button.

To use another domain, change `APP_URL` in `gradle.properties` or build with `-PAPP_URL=https://other.domain`.
