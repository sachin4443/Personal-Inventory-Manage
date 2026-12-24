# 03 – Data model (proposed changes)

Rules: **additive only** (new tables, new nullable columns, new allowed values); no table or column is dropped or
renamed; existing rows keep working. Every bulk data change (for example giving existing items new IDs) needs the
owner's approval first and is reversible. All new tables carry `business_id` so a partner only ever sees its own rows.

## Item IDs

Format `PREFIX-000001`, unique per business, **never reused** (a deleted item's ID stays retired).

| Category | Indian | British India | Princely States | Foreign |
|---|---|---|---|---|
| Banknote | IND | INB | INPB *[confirm]* | FOR |
| Coin | INC | INBC | INPC | FOC |
| Set | PIC | INBS *[confirm]* | INPS *[confirm]* | FIC |
| Other | OI | OBI | OPS | OF |

- Today codes come from a category + region template, else `ITM-0001`. Proposal: new items get the brief's prefixes;
  existing items keep their current code as `legacy_code` and receive a new ID in a one-time, previewed, reversible
  run **(owner approval needed before running)**. Product links use the numeric id, so no web address breaks.
- Counters already live in `counters`; a new `id_retired` guard stops reuse after deletion.

## Items – new columns (`items`)

| Column | Type | Notes |
|---|---|---|
| `item_type` | text | banknote / coin / set / other |
| `status` | text | incoming, under_review, listed, reserved, sold, returned (default derived from today's data) |
| `legacy_code` | text | previous code, searchable |
| `issuer`, `printer`, `prefix`, `inset_letter`, `signatory_title` | text | banknotes (`governor` already exists as signatory name) |
| `ruler`, `mint_mark`, `metal`, `variety` | text | coins |
| `weight_g`, `diameter_mm` | numeric | coins, entered by staff |
| `highlights` | text[] | star, error, fancy_serial, rare_signature, rare_variety, commemorative |
| `summary` | text | short factual summary (approved) |
| `expert_flag` | text | null / doubtful / sent / cleared, with note |
| `location_kind`, `location_ref` | text | shelf / album / vault / consignment + place |
| `consignor_party_id`, `consign_terms` | bigint, text | consignment owner and terms |
| `acquired_from`, `acquired_on` | text, date | source and date (`cost_price` exists) |
| `age_flag` | text | for the antiquities rule once the lawyer answers (see 08) |
| `qr_token` | text | random, printed on the label |

## New tables

| Table | Purpose | Key columns |
|---|---|---|
| `item_versions` | Every version of an item record | item_id, version, data jsonb, source (ai / staff / import), by, at |
| `ai_runs` | One AI read of one item | item_id, batch_id, provider, model, prompt_version, raw_output jsonb, tokens_in/out, cost, status |
| `ai_proposals` | Per-field proposal (extends today's `ai_suggestions`) | run_id, field, old, proposed, confidence 0–1, basis (read/matched/inferred), status, decided_by/at |
| `ai_batches` | Resumable whole-stock scans | scope, total, done, failed, status (running/paused/stopped/done), budget_stop |
| `ai_usage` | Cost per call, monthly cap | user_id, feature, provider, model, tokens, cost_inr, at |
| `ref_library` | Approved reference entries (notes/coins types) | kind, key fields, source, licence, approved_by |
| `stocktakes`, `stocktake_scans` | QR stock-take and mismatch report | location, started/finished, expected snapshot; scans with item, time, device |
| `reservations` | One active reservation per item | item_id, by, for (order/quote), expires_at; unique where active |
| `documents` | Quote, proforma, tax invoice, receipt, credit note, refund | type, series, number, status (draft/issued/cancelled), locked_at, totals, place_of_supply, pdf_file_id |
| `document_lines` | Lines | item_id, description, tax_code, qty, rate, discount, taxable, tax parts |
| `number_series` | Gap-free numbering per type and financial year | type, fy, prefix, next |
| `tax_rules` | Dated tax rates | tax_code, rate, valid_from, valid_to, approved_by |
| `offers` | Offer records | type, scope, value, starts/ends, usage limit, stacking, reason, price_source, price_date, expected_margin, status, approved_by |
| `price_sources`, `price_points` | Allowed sources and price history | source, licence/terms note; item or type, price, kind (estimate / confirmed sale), date |
| `leads`, `lead_events`, `consents` | Leads and consent | source, segment, score, reasons, next_action, stage; consent purpose, channel, given/withdrawn, text version |
| `conversations`, `messages` | One thread per customer across channels | channel, customer, item_ref, handed_over, assigned_to |
| `store_changes` | Partner rename / disable / delete requests | action, old/new name, consent text version, otp ok at, status, cancel_until |

`otp_codes` already has `purpose`, hashed code and attempts; it gains `account_id` + `action` binding and a 60-second
resend rule. `activity_log` stays the audit log and gains structured fields (entity, entity_id, before/after hash).

## Concurrency rules (server)
- Reserve and sell use `SELECT … FOR UPDATE` on the item row plus a unique active reservation; a second attempt gets
  "Item is reserved/sold".
- Reservations expire (default 30 minutes, configurable); a job releases them.
- Issued documents are read-only at the database level (trigger refuses updates except status → cancelled).
