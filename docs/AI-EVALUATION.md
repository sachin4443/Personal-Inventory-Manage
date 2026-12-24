# AI accuracy report (Phase 1 step 12)

The AI only **proposes** product details; staff approve every change. This report measures how often its proposals
are right, on photos whose correct details staff have written down beforehand (the **labelled test set**). It decides
Phase 1 exit check 1, using the targets in `docs/phase0/05-ai-accuracy-targets.md`.

Run it again whenever the AI model or the prompt changes (the prompt version, now `item-read-v1`, is in every report).

## 1. Prepare the test set (once)

Make a folder, for example `D:\ai-test-set`, with the photos and one file `labels.csv` (Excel → Save as → CSV UTF-8):

| Column | What to write |
|---|---|
| `id` | Any unique name for the item, e.g. `T001` |
| `front`, `back`, `edge` | Photo file names in the folder (`back`, `edge` optional) |
| `item_type` | banknote, coin, set or other |
| `country`, `denomination`, `year_series`, `serial_no`, `prefix`, `inset_letter`, `governor`, `signatory_title`, `printer`, `issuer`, `ruler`, `mint_mark`, `metal`, `variety`, `grade`, `region`, `fancy_type` | The correct value. Leave empty if you don't know or didn't check (not scored). Write `-` if the item really has none (e.g. a coin with no mint mark): then the AI should say "unknown". |
| `highlights` | `star`, `fancy_serial`, `commemorative`, `error`, separated by `;`, or `-` for none. Leave empty to skip. |

Rules agreed in Phase 0:
- **200 items** (120 notes, 80 coins), photographed with the app. A smaller set gives a report, but never a pass.
- One person labels, a second checks 20% of the rows.
- **Never use this set to tune the AI.** Keep the separate 50-item tuning set for trying prompt changes.
- Use test items only, not customer data.

## 2. Run it

On the server, in an administrator Command Prompt:

```
cd C:\SeetaramHisab\app\server
set SH_CONFIG=C:\SeetaramHisab\config.env
node src\cli.js ai-eval D:\ai-test-set
```

Options: `--limit 20` (only the first 20 items, for a quick look), `--business 2` (whose reference library to give the
AI; default the first shop), `--min-items 200`.

- It uses the AI key and model set in **Admin → AI Agent**, sends each item once, and logs the cost in **Admin → AI
  usage** as "AI accuracy test". The monthly AI budget applies: if it runs out, the run stops; run it again next month
  or after raising the budget.
- Answers are saved in `results\answers-….json`. If the run stops (budget, internet, closed window), run the same
  command again: items already answered are not sent again. A changed model or prompt version starts a fresh file.
- Nothing in the shop's products changes.

## 3. Read the report

`results\report-<date>-<model>-<prompt>.md` (open in any text editor, or paste into a Markdown viewer) and a `.csv`
with one row per item (✓ right, ✗ wrong with what the AI said, – unknown).

| Number | Meaning |
|---|---|
| Accuracy | right ÷ answered |
| Coverage | answered ÷ labelled |
| Guessing | wrong ÷ (wrong + "unknown"): for fields photos can't show reliably (mint mark, metal, variety, grade, errors), the AI must say "unknown" instead of guessing; target ≤ 10% |
| High-conf. right | answers with confidence ≥ 0.85 that were read from the photo or matched to the library. "Accept all high-confidence" uses these, so they must be right ≥ 98% of the time |

How values are compared: serials, prefixes and inset letters exactly (spaces and dashes ignored); denominations by
number and unit ("One Rupee" = "1 Rupee" = "Re 1"); a year inside a labelled range counts as right; grades within one
step count as right (exact grade shown separately); governor names in any common spelling.

**Exit check 1 passes** only when the set has at least 200 items, every field with a target and enough labels meets
it, and high-confidence answers are right ≥ 98% of the time. Weight and diameter are not scored (not from photos);
authenticity is never decided by the AI.
