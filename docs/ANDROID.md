# Android app

| | |
|---|---|
| APK to install | **`dist/369numis-3.2.3.apk`**. It can also be downloaded at `https://369numis.shop/download/android`. |
| Package | `com.personalinventory.app`, version 3.2.3 (code 15), name **369numis**. It installs over the old app (same signing key), no uninstall needed. |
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
| **Back button** | Closes the open window first, then goes back a page. On the home screen, press it twice to exit. |
| **Status bar** | Its colour follows the theme chosen in Admin. |
| **Links** | `https://369numis.shop/...` links (for example a catalogue link) can open in the app. Every other site opens in the phone's browser or app. |

Security:

- `bridge.js` is injected only into pages of the app's own domain (main frame, HTTPS).
- Native code checks the origin of every message again.
- Only HTTPS is allowed, only system certificate authorities are trusted, and certificate errors are never ignored.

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
