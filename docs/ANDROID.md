# Android app

| | |
|---|---|
| APK to install | **`dist/SeetaramHisab-2.0.0.apk`**. It can also be downloaded at `https://seetaramhisab.panditbazar.com/download/android`. |
| Package | `com.personalinventory.app`, version 2.0.0 (code 7). It installs over the old 1.x app. |
| Android versions | 8.0 (API 26) to 16 (API 36). Fingerprint needs a phone with a fingerprint sensor. |
| Server it opens | `APP_URL` in `android/gradle.properties` (`https://seetaramhisab.panditbazar.com`) |

## Install

1. Copy the APK to the phone, or open the download link on the phone.
2. Tap the file and allow **Install unknown apps** for your browser or file manager when Android asks.
3. Open **Seetaram Hisab** and sign in with the email code.
4. Go to **More → Sign-in & security → Fingerprint on this phone → Turn on**. From then on, sign in with your fingerprint.

## What the app adds to the website

The app shows the same web app as the browser, so all data and permission checks stay on the server. Through `assets/bridge.js` (`window.SHNative`) it also adds:

| Feature | How |
|---|---|
| **Fingerprint sign-in** | <ul><li>The server gives this phone a device id and a random secret: `POST /api/auth/device/register`.</li><li>The secret is encrypted with an **Android Keystore AES-GCM key that works only after a fingerprint check** (BiometricPrompt, BIOMETRIC_STRONG). The key becomes invalid if a new fingerprint is added to the phone.</li><li>To sign in, the fingerprint unlocks the secret and the app sends it to `POST /api/auth/device/login`.</li><li>Removing the device in Sign-in & security, or signing out everywhere, ends it on the server.</li></ul> |
| **Reminder notifications** | The web app sends the upcoming reminders to the app, which schedules them with AlarmManager. They are scheduled again after the phone restarts. Tapping a notification opens Reminders. On Android 13+ the app asks for notification permission once. |
| **Invoice/report PDFs** | Opened in the built-in PDF viewer (pinch zoom), with **Share** and **Open with**. |
| **Save files** | CSV, PDF and backup files go to **Downloads/Seetaram**. |
| **Share / WhatsApp** | Files and messages open WhatsApp (or WhatsApp Business) directly, or the share sheet. Sharing a product sends its photo with the name, price and the shop product link as the caption. This works with the existing APK: no new build is needed. |
| **Photos** | Camera, gallery or files when adding item or bill photos. Images are rotated correctly and resized. |
| **Back button** | Closes the open window first, then goes back a page. On the home screen, press it twice to exit. |
| **Status bar** | Its colour follows the theme chosen in Admin. |
| **Links** | `https://seetaramhisab.panditbazar.com/...` links (for example a catalogue link) can open in the app. Every other site opens in the phone's browser or app. |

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

To use another domain, change `APP_URL` in `gradle.properties` or build with `-PAPP_URL=https://other.domain`.
