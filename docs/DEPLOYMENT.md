# Deploying on Windows Server (IIS + PostgreSQL)

The domain is `369numis.shop`, served from 103.14.120.208. The DNS A record must point to that address.

**Moved from `seetaramhisab.panditbazar.com`:** the installer adds `369numis.shop` to the same IIS site, gets its SSL certificate with win-acme, and changes `PUBLIC_URL` in `config.env` to the new address. The old address is then removed from IIS (http and https binding), so only `369numis.shop` answers. The Android app 3.0.0 opens the new address; the old app (2.x) must be updated. To stop win-acme renewing the old certificate: run `wacs.exe`, choose **Manage renewals**, pick the old address and **Cancel renewal**. The folder `C:\SeetaramHisab`, the IIS site and the scheduled task keep their old names, so no data moves.

## What `install-server.bat` does

`install-server.bat` runs `deploy\windows\install.ps1` as administrator. Each step is safe to repeat.

| Step | Details |
|---|---|
| Node.js | If Node.js 20 or newer is missing, it installs Node.js 22 LTS silently. |
| App files | It copies `server\` to `C:\SeetaramHisab\app` and runs `npm ci --omit=dev`. |
| Settings | On the first run it asks for the DB and Gmail details. It writes `C:\SeetaramHisab\config.env`, which only Administrators and SYSTEM can read. It also creates a random `SECRET_KEY` and picks a free port, normally 5310. |
| Database | `node src\cli.js check-db` creates the `SitaramHisabKhata` database if needed, then creates or updates its tables. New versions add their changes (for example `002_shop.sql`: item details, active flags, online orders and analytics; `003_invoice.sql`: order approval, delivery charge and GST type on bills) automatically; existing data is kept. |
| Background app | The scheduled task **SeetaramHisab** runs as SYSTEM, starts with Windows and restarts the app if it stops. Logs go to `C:\SeetaramHisab\data\logs\server.log`. |
| IIS | It installs URL Rewrite and ARR if missing and turns on the ARR proxy. It creates the site **SeetaramHisab** for the domain, with folder `C:\SeetaramHisab\iis` and an app pool with no managed code. |
| `web.config` | Every request is forwarded to `http://127.0.0.1:<port>`. `/.well-known/acme-challenge/` is not forwarded, so SSL renewals work. |
| SSL | It runs `wacs.exe` from `C:\Users\Administrator\Downloads\win-acme.v2.2.9.1701.x64.pluggable` with IIS as the source and the installation target. The certificate is bound to the site and **win-acme renews it automatically** with its own scheduled task. After that, HTTP redirects to HTTPS. |
| Firewall | It opens ports 80 and 443. |
| APK | If `dist\369numis-*.apk` exists, it is copied so it can be downloaded at `https://<domain>/download/android`. |

Options:

```bat
install-server.bat -Reconfigure
```

```bat
install-server.bat -SkipSsl
```

```bat
install-server.bat -ForceSsl
```

```bat
install-server.bat -WacsDir D:\win-acme
```

```bat
install-server.bat -Port 5400
```

- `-Reconfigure` asks for the DB and email settings again.
- `-SkipSsl` skips the SSL step, for example while the DNS is not ready yet.
- `-ForceSsl` asks win-acme for a certificate again.
- `-WacsDir` uses win-acme from another folder.
- `-Port` sets the port. This only takes effect when `config.env` is written.

## Folders on the server

```
C:\SeetaramHisab\
  app\            the server and web app (replaced on every update)
  data\           uploads, backups, custom logo, logs  ← back this folder up with the database
  iis\web.config  IIS → Node reverse proxy
  config.env      DB password, SMTP, secret key (private, not in git)
  run-server.cmd  started by the scheduled task
```

## config.env keys

| Key | Meaning |
|---|---|
| `PUBLIC_URL` | `https://369numis.shop`. It is used in emails and links. Cookies are marked Secure when it starts with https. |
| `PORT`, `HOST` | Where Node listens. Keep `HOST=127.0.0.1` so the app is reachable only through IIS. |
| `DB_HOST` `DB_PORT` `DB_NAME` `DB_USER` `DB_PASSWORD` | The PostgreSQL connection. |
| `DATA_DIR` | `C:\SeetaramHisab\data` |
| `SECRET_KEY` | Random, 64 hex characters. It protects sign-in codes and the encrypted SMTP password. Do not change it after setup. |
| `SMTP_HOST` `SMTP_PORT` `SMTP_SECURE` `SMTP_USER` `SMTP_PASS` `SMTP_FROM` `SMTP_FROM_NAME` | The email sender. Settings saved in **Admin → Email** take priority over these. |

After you edit `config.env` by hand, restart the app with these two commands:

```bat
schtasks /End /TN SeetaramHisab
```

```bat
schtasks /Run /TN SeetaramHisab
```

You can also run `install-server.bat` again.

## Gmail app password

Gmail needs an **app password**. Your normal Gmail password will not work.

1. Turn on 2-Step Verification in your Google Account.
2. Go to Google Account → Security → **App passwords** and create one.
3. Enter the 16 letters in the installer or in **Admin → Email**. Spaces are removed automatically.

## Troubleshooting

| Problem | Check |
|---|---|
| The installer stops at **Database** | The PostgreSQL service is running. The password is correct, so run `install-server.bat -Reconfigure`. `DB_HOST` and `DB_PORT` are correct. |
| "The app did not start" | Read `C:\SeetaramHisab\data\logs\server.log`. |
| 502 error in the browser | The app is not running. Run `schtasks /Run /TN SeetaramHisab`. |
| SSL step fails | `nslookup 369numis.shop` must show 103.14.120.208. Port 80 must be open from the internet. Then run `install-server.bat -ForceSsl`. |
| Sign-in code email doesn't arrive | Go to **Admin → Email → Test**. Check the spam folder and the Gmail app password. |
| Another site already uses the domain in IIS | The installer reuses that site and points it to `C:\SeetaramHisab\iis`. |

## Backups

- The app makes a backup of every business at 02:30 each night. It keeps the last 14; you can change this in Admin.
- Backups are stored in `C:\SeetaramHisab\data\backups`.
- Owners can download or restore a backup from **More → Backup & data**.
- For a full server backup, also back up the PostgreSQL database:

```bat
pg_dump -U postgres -F c SitaramHisabKhata > SitaramHisabKhata.dump
```

  Also back up the `data` folder.
