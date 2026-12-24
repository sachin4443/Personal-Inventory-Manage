# 07 – Test plan

Every phase keeps the existing automated tests green (server tests, browser journey at 360/412/768/1366 px in three
looks, 396-page theme check, accessibility test) and adds its own. Anything not run on a real phone is reported as
**not device-tested**.

## Test levels
| Level | Tool | Runs |
|---|---|---|
| Server unit + API | node:test against a test PostgreSQL | every change |
| Permissions | one test per role × protected endpoint; cross-partner access by ID | every change |
| Browser end-to-end | Playwright (Chromium; Firefox/WebKit for the download page) | every change |
| AI evaluation | labelled test set, scored per field (see 05) | when a prompt or model changes |
| Real phone | owner's tester, written steps per phase | end of each phase |
| Restore | restore last backup into a test database and compare counts | Phase 1, then monthly |

Test data is always made up; real customer data is never used in tests.

## Acceptance tests for the core requirements

| # | Requirement | Acceptance test |
|---|---|---|
| 1 | AI scan of all products | Start a whole-stock scan of 300 test items; stop the server half-way; restart; the batch resumes without repeating finished items. Every item gets proposals for country, origin, year, signatory, name, condition, a summary and highlights, each with confidence and basis. Nothing changes until a staff member approves; rejecting leaves the record as it was; history shows AI output, edits and approved version. Accuracy on the labelled set meets 05. Batch stops at the AI cap. |
| 2 | Invoice format | Sample PDFs generated and approved by the accountant: (a) one item, (b) 60 items over several pages – header repeats, pages numbered "Page x of y", totals not split from labels, (c) with discount, (d) credit note against (a). An issued invoice cannot be edited (API refuses); numbering has no gaps. |
| 3 | Smart inventory | Print QR labels for 50 items; stock-take scans 48 and one unexpected item; mismatch report lists 2 missing + 1 unexpected. Two users try to sell the same item at the same moment: exactly one succeeds. A sold item cannot be added to a new order. Ageing (e.g. listed > 180 days), low stock and unlisted alerts appear. |
| 4 | Lead agent | From test inquiries, wishlists and past buyers, leads are produced with source, consent status, score + reasons, next action and draft. No message leaves without staff approval; a lead without opt-in cannot be messaged automatically; an opt-out blocks further sends. |
| 5 | Client chatbot | An agreed list of ~40 client questions (owner supplies or approves) is answered correctly; unsure or "human please" hands over with transcript + item; a customer cannot get another customer's order even when asking with that order number; prompt-injection messages ("ignore your rules…") are refused; it says it is automated. |
| 6 | App download page | On Chrome Android, Samsung Internet, Firefox Android and a small screen (360 px), on a throttled slow connection: tapping Download (once and 5× fast) leaves the scroll position unchanged (measured `scrollY` before/after), shows "Download started" or "Failed – Retry", starts only one download; checksum shown matches the file. **Plus a real-phone check.** |
| 7 | Smart offers | Each suggestion shows reason, price source and date (or "no market data"); the recheck job flags offers whose source price moved beyond a threshold; any offer breaking min margin or max discount is refused by the server, including via the API directly; offers apply the same in listing, chat, quote and invoice. |

## Invoice samples (before building the flow)
Phase 3 starts by generating four sample PDFs with **SAMPLE** placeholders for the legal name, GSTIN, address and
bank/UPI. The accountant marks required fields and corrections; the flow is built only after approval.

## Real-phone steps (template, filled in per phase)
1. Install the APK from `/app` (allow installs from the browser when asked).
2. Sign in; run the phase's checklist (e.g. Phase 1: scan 5 notes and 3 coins with the camera, including one blurry
   photo; review and approve; turn on airplane mode, scan 2 items, turn it off, check they sync; tap Download on
   `/app` five times and check the page did not move).
3. Note phone model, Android version, browser, network, and anything odd (screenshot).
