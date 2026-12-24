# 369numis – architecture

Current system, including every phase of the 24 Dec 2026 brief.

```
 Android app (WebView + native screens)        Browser (public shop, customers, back office)
   │  native: camera + QR scan (3.3/3.4),           │
   │  offline drafts + scans + sync (3.3/3.4),      │
   │  fingerprint, file save/share                  │
   └───────────────── HTTPS ───────────────────────┘
                         │
                 IIS (reverse proxy, SSL)            ← owner's Windows server
                         │
          Node.js + Express server (server/src)
   ├─ /api/...   (today)   /api/v1/... (planned, for native screens)
   ├─ auth: OTP, password, PIN, passkey/fingerprint, sessions
   ├─ permissions: roles per business, checked on every route
   ├─ services: items, import, files/photos, invoices/PDF, shop/orders, offers, plans, SEO, backups, scheduler
   ├─ AI gateway: Gemini / OpenAI / Claude switch + fallback, usage + cost log, monthly cap, versioned prompts, batch runner
   ├─ inventory: places + transfers, one-off rule (DB trigger), order holds, QR labels, stock-take, alerts, provenance
   ├─ sales: documents (quote, proforma, receipt, credit note), invoice lock, smart offers with limits
   ├─ growth: leads + CRM (routes/crm.js), shop chat (routes/chat.js, services/chatbot.js), wishlist alerts
   ├─ partner store account: rename / disable / delete with emailed codes (routes/storeAccount.js)
   ├─ market intelligence: labelled price history, similar sales, owner dashboard (routes/intel.js)
   └─ jobs (scheduler): backups + monthly restore test, social posts, AI batches, offer rechecks, wishlist alerts,
      store deletions after the cancel window
                         │
        PostgreSQL (business data)      Files folder (originals, display copies, sized copies, backups)
```

## Principles
1. **Extend, don't rebuild.** New features are new tables, routes and screens next to working ones.
2. **Server decides.** Roles, partner isolation, stock locks, offer limits and invoice locking are enforced in the
   server and, where possible, in the database (unique indexes, row locks, triggers).
3. **AI proposes, people decide.** AI is only called from the server; results are stored as proposals with the raw
   output, model and prompt version; nothing is overwritten without approval. Text from photos, imports and chats is
   data, never instructions.
4. **Originals are sacred.** Uploaded photos are never changed; display and sized copies are derived.
5. **Additive migrations.** Numbered SQL files in `server/src/migrations`, never dropping or renaming.
6. **Same web app everywhere.** The Android app shows the web app; native code only where the web cannot do the job
   (reliable camera framing and QR scanning, offline storage, fingerprint, files).

## Android (planned additions)
- CameraX screen for framed capture and QR scanning; ML Kit barcode scanning on the phone (no network).
- Room database for offline drafts (photos + fields); WorkManager uploads them with an idempotency key (the server
  already ignores duplicate uploads by `upload_key`). Conflicts (record changed on the server meanwhile) are shown to
  the user, never merged silently. Reserve, sell and invoice are online only.
- Minimum Android 8.0 (API 26). Same signing key for every release (back-up instructions in docs/ANDROID.md).

## Environments
- **Live**: owner's server, `config.env` holds secrets (never in git or the app).
- **Test**: local/CI PostgreSQL with made-up data; tests never touch live data.

## Backups
- Nightly per-business backup of data + files (exists), 14 kept. Planned: monthly automatic restore test into a test
  database, and an off-site copy. Targets to confirm: lose at most 24 h of data (RPO), back within 4 h (RTO).

## Documents
- Phase 0 plan: `docs/phase0/`
- Progress and decisions: `PROGRESS.md`
- Deployment: `docs/DEPLOYMENT.md` · Android: `docs/ANDROID.md` · Security: `docs/SECURITY.md` ·
  Performance: `docs/PERFORMANCE.md` · SEO: `docs/SEO.md`
