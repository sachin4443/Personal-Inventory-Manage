# PROGRESS

Read this first in a new session. Keep it short and current.

## Where we are
- **Brief**: "369numis platform build prompt (revised 24 Dec 2026)" – seven core requirements, phases 0–5 (+4B).
- **Current phase**: **Phase 0 – discovery**, documents written, **waiting for owner sign-off**.
- Branch: `claude/sleepy-cray-ht1ie1`. Live site: 369numis.shop (owner deploys with `install-server.bat`).

## Done
- Before the brief: full shop + back office + Android app (see README). Shopping-experience phases 1–4
  (search, filters, collections, checkout, delivery & GST option, short titles, image sizes, speed, accessibility).
- Phase 0 documents: `docs/phase0/00`–`08`, `docs/ARCHITECTURE.md`.

## Next
1. Owner signs off Phase 0 (with changes, if any).
2. Phase 1 plan (core catalog): sign-in hardening, roles, item IDs, import, AI scan + review queue, reference library,
   grading guide, history, audit, backup restore test, offline sync, download page fix. Show plan → approval → build.

## Decisions
| Date | Decision |
|---|---|
| 24 Dec 2026 | Extend the existing system; no full rewrite |
| 24 Dec 2026 | Android stays a WebView app; native screens only for camera/QR scan and offline drafts |
| 24 Dec 2026 | Offers = core requirement 7; partner store = Phase 4B |
| 24 Dec 2026 | Working defaults in `docs/phase0/00-overview.md` (model, partners, chatbot on web first, AI cap, test set…) |

## Waiting on the owner
- Phase 0 sign-off; real-phone tester and deadline; product list + photos to import; licensed catalogs for the
  reference library; confirm ID prefixes INPB / INBS / INPS; confirm quantity rule for low-value items.
- Lawyer and accountant answers: `docs/phase0/08-legal-questions.md`.

## Known issues
- Collection page: opening Filters measures 200–216 ms on a 4×-slowed phone (target 200 ms).
- Download-page scroll jump: not reproduced (Chromium, Pixel 7 emulation, normal + slow network, 3 taps); need the phone model, browser and a screen recording.
