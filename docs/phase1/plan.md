# Phase 1 – Core catalog: plan

Status: **waiting for owner approval** · 24 Dec 2026 · Phase 0 signed off the same day.

Phase 1 is the first usable release of the revised brief: sign-in and roles, item IDs, import, the AI item scanner
(core requirement 1) with review queue, reference library, grading guide, history, audit log, backups with a tested
restore, offline capture, and the download page (core requirement 6).

## Exit checks (from the brief)
1. AI accuracy targets in [05](../phase0/05-ai-accuracy-targets.md) met on the labelled test set (not used for tuning).
2. A restore test passes: last backup restored into a test database, counts and files match.
3. Tapping Download keeps the page position (automated on Chrome/Firefox/WebKit engines + a real phone).
4. All existing tests stay green; new tests for each step below; real-phone checklist done (else "not device-tested").

## Build steps (each one is committed, tested and keeps the app working)

| # | Step | What changes | Tests |
|---|---|---|---|
| 1 | **AI foundations** | `ai_runs`, `ai_usage` tables; every AI call logs provider, model, prompt version, tokens, cost (₹); monthly cap in Admin (default ₹3,000, warning at 80%, hard stop); prompts moved to versioned files with their own tests; photo/import/chat text passed as data only | cap stops calls; cost logged; prompt-injection text in a photo/import does not change output format |
| 2 | **Roles and sign-in** | New business roles scanner, editor, sales, accountant (existing owner/manager/staff/viewer keep working); Admin → Team to assign them; second step for sensitive admin actions; list of active sessions + "sign out other devices"; OTP bound to one action, resend after 60 s | role × endpoint test for every protected route; cross-partner access by ID refused |
| 3 | **Item IDs** | Brief's prefix table (incl. INPB/INBS/INPS); IDs never reused; `legacy_code` kept and searchable; **re-ID of existing items**: preview list → owner approves → run → can be undone | no duplicate or reused ID under parallel creation; re-ID preview = result; undo restores |
| 4 | **Catalog fields + history** | New note/coin fields (issuer, printer, prefix, inset letter, signatory title; ruler, mint mark, metal, variety, weight, diameter), item type, status, highlights, summary, expert flag; `item_versions` on every save (AI / staff / import) with who and when; item form and product page show the new fields only when filled | version written on every path; old items unchanged |
| 5 | **AI item read + review queue** | One AI read per item from front/back (coin edge optional): per field value + confidence + basis (read / matched / inferred), "unknown" allowed; grade suggestion with visible defects and the fixed warning; highlights; summary built from approved fields only; never "genuine" – doubtful → expert flag. **Review queue** and **Review item** screens: side by side, accept/edit/reject per field, "accept all high-confidence", raw output kept | proposals never change the item until approved; reject leaves it unchanged; history shows AI output, edits, approved version |
| 6 | **Whole-stock scan** | `ai_batches`: scope (all / category / not scanned since…), estimate (items, cost, time), runs in the background, pause / resume / cancel, survives server restart, stops at the cap | kill the server half-way → resumes without repeating finished items; cap stops the batch |
| 7 | **Import** | Existing Excel/CSV import gains: column mapping preview, bad rows, **possible duplicates** (notes: country + denomination + series + prefix + serial; coins: same type fields), optional AI check of each row against its photos → review queue | bad and duplicate rows reported, nothing imported until confirmed |
| 8 | **Reference library + grading guide** | Admin screens to add approved reference entries (note/coin types, signatories with dates, printers) with source and licence; AI marks "matched" only when an entry was used. Grading guide per item type with **your own or licensed photos** (no copying from websites) | "matched" only with a library entry; guide shows only approved images |
| 9 | **Download page (core 6)** | Feedback next to the button ("Download started" / "Failed – Retry"), repeat taps ignored for a few seconds, file size, release date, minimum Android, SHA-256, install steps; correct file type over HTTPS; in-app "Update available" notice; signing-key backup steps in docs/ANDROID.md; fix the jump once reproduced on your phone | scroll position unchanged after 1 and 5 fast taps on slow network in 3 browser engines; checksum matches file |
| 10 | **Android native capture + offline** | CameraX scan screen with frame and on-phone quality checks (blur, glare, item in frame) → retake reason; Room drafts (photos + fields) when offline; WorkManager upload with the existing duplicate-safe upload key; "waiting to sync" count; conflicts shown, never merged silently; APK 3.3.0 signed with the same key | unit tests for draft store and sync; airplane-mode scenario on emulator; **real-phone check** |
| 11 | **Backups + restore test** | Restore-test job (monthly + on demand): restores the latest backup into a separate test database and compares row counts and file checksums; result in Admin; optional off-site copy folder (e.g. a second disk or your cloud drive folder) | restore test passes on test data; a deliberately broken backup is reported as failed |
| 12 | **AI evaluation** | Script scores the labelled set per field (accuracy, coverage, calibration) and writes a report; run per prompt/model change | report produced; exit check 1 read from it |

Order: 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 11 → 10 → 12. Step 9 (download page) can move first if you want it
sooner.

## Data model
As in [03-data-model](../phase0/03-data-model.md), Phase 1 part only: new item columns, `item_versions`, `ai_runs`,
`ai_proposals` (today's `ai_suggestions` keeps working and is migrated into it), `ai_batches`, `ai_usage`,
`ref_library`, role values, OTP action binding. All additive; the re-ID run (step 3) is the only bulk data change and
needs your approval when we get there.

## APIs (new, under `/api/v1/…` and the existing `/api/…` style)
`/ai/usage`, `/ai/batches` (create, pause, resume, cancel, status), `/items/:id/read` (queue an AI read),
`/review` (queue), `/review/:itemId` (proposals; accept / edit / reject per field), `/items/:id/versions`,
`/items/reid/preview` + `/items/reid/run` + `/items/reid/undo`, `/import/preview` (bad rows, duplicates),
`/library` (CRUD, admin), `/grading-guide`, `/team` (roles), `/auth/sessions` (list, sign out others),
`/backups/restore-test`, `/app/release` (version, size, date, min Android, SHA-256).

## What I need from you
| Need | For step | If not ready |
|---|---|---|
| **Labelled test set**: 200 items (120 notes, 80 coins) photographed front + back with correct details, plus 50 more for tuning; names of the labeller and checker | 12 (exit check) | I build everything with made-up test data; Phase 1 cannot **exit** without it |
| Your product list (Excel/CSV) and photos | 7 | Import is tested with made-up files |
| Reference sources you approve (books/catalogs you own or may use) and grading photos you own | 8 | Screens built empty; AI can only answer "read" or "inferred", not "matched" |
| Confirm prefixes INPB / INBS / INPS and the "< ₹500 = one record with quantity" rule | 3 | Defaults used |
| Who tests on a real phone; the phone and browser where the download page jumps (+ screen recording) | 9, 10 | Marked "not device-tested" |
| Working AI key with enough quota (Gemini today) | 5, 6, 12 | Labelled mock AI for tests |

## Risks
- **Accuracy targets** depend on photo quality and the reference library; grade, metal, mint mark and variety are
  suggestion-only by design (see 05).
- **Whole-stock scan cost**: shown before starting; the cap stops it.
- **Native camera**: different phones behave differently; the real-phone check matters.
- Size: Phase 1 is the largest phase; I'll report after each step so you can see progress.
