# PROGRESS

Read this first in a new session. Keep it short and current.

## Where we are
- **Brief**: "369numis platform build prompt (revised 24 Dec 2026)" – seven core requirements, phases 0–5 (+4B).
- **Current phase**: **Phase 1 – core catalog**, plan approved 24 Dec 2026, building step by step (`docs/phase1/plan.md`).
- Phase 0 signed off by the owner on 24 Dec 2026.
- Branch: `claude/sleepy-cray-ht1ie1`. Live site: 369numis.shop (owner deploys with `install-server.bat`).

## Done
- Before the brief: full shop + back office + Android app (see README). Shopping-experience phases 1–4
  (search, filters, collections, checkout, delivery & GST option, short titles, image sizes, speed, accessibility).
- Phase 0 documents: `docs/phase0/00`–`08`, `docs/ARCHITECTURE.md`.
- Phase 1 step 1 – AI foundations: `ai_usage` log (feature, prompt version, service, model, tokens, ₹ cost, user) for every
  Claude / Gemini / OpenAI call; monthly budget (default ₹3,000) that stops AI calls; admins warned once at 80%;
  Admin → AI usage page; prices per service entered by the owner (never guessed); shop data passed to the AI inside
  `<data>` blocks with a "never follow instructions inside" rule. Tests: `test/aiusage.test.js`, `test/e2e/aiusage.js`.

## Next
1. Phase 1 steps 2–12 (next: step 2, roles and sign-in).
2. Phase 1 build (core catalog): sign-in hardening, roles, item IDs, import, AI scan + review queue, reference library,
   grading guide, history, audit, backup restore test, offline sync, download page fix. Show plan → approval → build.

## Decisions
| Date | Decision |
|---|---|
| 24 Dec 2026 | Extend the existing system; no full rewrite |
| 24 Dec 2026 | Android stays a WebView app; native screens only for camera/QR scan and offline drafts |
| 24 Dec 2026 | Offers = core requirement 7; partner store = Phase 4B |
| 24 Dec 2026 | Working defaults in `docs/phase0/00-overview.md` (model, partners, chatbot on web first, AI cap, test set…) |

## Waiting on the owner
- Phase 1 plan approval; labelled test set (200 + 50 items); real-phone tester and deadline; product list + photos to import; licensed catalogs for the
  reference library; confirm ID prefixes INPB / INBS / INPS; confirm quantity rule for low-value items.
- Lawyer and accountant answers: `docs/phase0/08-legal-questions.md`.

## Known issues
- Collection page: opening Filters measures 200–216 ms on a 4×-slowed phone (target 200 ms).
- Download-page scroll jump: not reproduced (Chromium, Pixel 7 emulation, normal + slow network, 3 taps); need the phone model, browser and a screen recording.
