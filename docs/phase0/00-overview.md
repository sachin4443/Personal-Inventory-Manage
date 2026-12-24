# 369numis platform – Phase 0 (discovery)

Status: **signed off by the owner, 24 Dec 2026** · 24 December 2026 · no code changed in this phase.

Phase 0 turns the revised build brief into an agreed plan before any code is written.
Phase 0 is finished when the owner signs off these documents (see "Sign-off" below).

| # | Document | What it answers |
|---|---|---|
| 01 | [Current system audit](01-current-system-audit.md) | What already exists, what each requirement can reuse, what is missing |
| 02 | [User flows and screens](02-user-flows-and-screens.md) | Who does what, step by step, and which screens are needed |
| 03 | [Data model](03-data-model.md) | New tables and columns (all additive), item IDs, statuses |
| 04 | [Permissions](04-permissions.md) | Role × action table, enforced on the server |
| 05 | [AI accuracy targets](05-ai-accuracy-targets.md) | Target per field, which targets photos cannot reach, the labelled test set |
| 06 | [Monthly cost estimate](06-costs.md) | AI, email, messaging, hosting – with the assumptions |
| 07 | [Test plan](07-test-plan.md) | Acceptance tests for the core requirements, invoice samples, real-phone steps |
| 08 | [Legal, tax and privacy questions](08-legal-questions.md) | Questions for a lawyer and the accountant – not decided by us |
| – | [Architecture](../ARCHITECTURE.md) | How the system fits together and what changes |
| – | [PROGRESS](../../PROGRESS.md) | Done, pending, decisions – for any new session |

## Decisions already taken (24 Dec 2026)

| Decision | Choice | Why |
|---|---|---|
| Rebuild or extend | **Extend** the current Node/PostgreSQL server, React web app and Android app | Brief rule 8; most building blocks exist and are tested |
| Android | Keep the current app (it shows the web app), **add native screens only where needed**: CameraX scan/QR, offline drafts | A full Kotlin/Compose rewrite would roughly triple the work and duplicate working features |
| Requirement numbering | Offers = core requirement **7** (detail section "Requirement 8"); partner store = **Phase 4B** (detail section "Requirement 7") | The brief numbers them differently in two places |

## Working defaults (used until the owner says otherwise)

These were proposed on 24 Dec and approved with "Approve Phase 0 plan". Each can still be changed; anything marked
**[confirm]** must be confirmed before the phase named.

| Topic | Default | Needed by |
|---|---|---|
| Business model | Retail to collectors + wholesale to dealers; consignment allowed; no auctions yet | Phase 0 (assumed) |
| Partner model | Each partner collects payment and issues its own invoice; 369numis charges a plan fee (as today) | Phase 0 (assumed) |
| APK page audience | Public | Phase 1 |
| Chatbot first channel | Website (WhatsApp later: needs Business API account + approved templates) | Phase 4 |
| Labelled AI test set | 200 items (120 notes, 80 coins), labelled by the owner's staff, never used for tuning **[confirm who labels]** | Phase 1 |
| AI budget | Hard monthly cap, default ₹3,000, set in Admin **[confirm]** | Phase 1 |
| Email | Existing Gmail SMTP; no SMS / WhatsApp API yet | – |
| Invoice details, GST | Placeholders marked **SAMPLE** until the accountant confirms; GST off as today | Phase 3 |
| Offer limits | Max discount 20%, min margin 15%, owner approves **[confirm]** | Phase 3 |
| Market price sources | Only sources whose terms allow it, plus our own sales; current AI web check labelled "estimate" | Phase 5 |
| Missing ID prefixes | Princely States banknote **INPB**, British India set **INBS**, Princely States set **INPS** **[confirm]** | Phase 1 |
| Identical low-value items | One record with a quantity below ₹500 **[confirm]** | Phase 1 |
| Partner deletion cancel window | 14 days **[confirm]** | Phase 4B |
| Languages | English now; texts kept in one place, ready for Hindi | – |
| Brand colours | Keep the current Pearl / Royal Green / Luxury Black looks (not navy #14243A) **[confirm]** | – |
| Acceptable data loss / downtime | RPO 24 h (nightly backup), RTO 4 h; hourly database backup possible on request **[confirm]** | Phase 1 |

## Still open (owner)

1. Who tests on a real phone, and the deadline for Phase 1.
2. Shipping: couriers, insurance (default: India Post / courier with tracking; returns as already agreed).
3. Existing data to import: product list file(s), photos, and any catalogs we are **licensed** to use for the reference library.
4. Legal and tax questions in [08](08-legal-questions.md) – for the lawyer and the accountant.

## Sign-off

Phase 0 exits when the owner replies "Phase 0 signed off" (with any changes). Phase 1 then starts with its own short
plan and approval, as the brief requires.
