# 05 – AI accuracy targets

The AI only **proposes**. Staff approve every change. These targets decide whether Phase 1 can exit; they are
measured on a labelled test set the AI was never tuned on.

## Test set (to agree)
- **200 items**: 120 banknotes, 80 coins; mix of British India, Republic India, Princely States and foreign; some
  star notes, errors, fancy serials and commemoratives. Front and back photos taken with the app.
- **Labelled by** the owner's staff (one person labels, a second checks a 20% sample) **[confirm names]**.
- Kept apart: the set is never shown to prompts during tuning; a second, smaller tuning set (50 items) is used instead.
- Measured per field: correct, wrong, "unknown" (abstained). Abstaining is allowed and better than guessing.

## How we score
- **Accuracy when answered** = correct ÷ (correct + wrong).
- **Coverage** = answered ÷ all items.
- **Calibration**: proposals marked *high* confidence must be right at least 98% of the time – that is what lets staff
  use "Accept all high-confidence".

## Targets per field

| Field | Target accuracy when answered | Min coverage | Realistic from photos? |
|---|---|---|---|
| Item type (note/coin/set) | 99% | 99% | Yes |
| Country / issuing state | 97% | 95% | Yes |
| Denomination | 97% | 95% | Yes |
| Serial number (notes) | 97% exact | 90% | Yes, if photo is sharp – digit-level errors possible |
| Prefix, inset letter | 95% | 85% | Mostly |
| Year / series | 90% | 75% | Partly: many notes carry no year; series inferred from signature |
| Signatory name (governor) | 90% | 80% | Partly: read from signature print + reference library |
| Signatory title | 90% | 80% | Partly (follows from signatory and issue) |
| Printer, issuing authority | 85% | 60% | Partly; often inferred, not read |
| Coin ruler / authority | 85% | 75% | Partly; worn coins and scripts lower it |
| Mint mark | 75% | 50% | **Often not** – tiny, worn, lighting dependent |
| Metal | 70% | 50% | **Not reliable** – colour misleads; staff confirm |
| Variety | 60% | 30% | **Not reliable** without the reference library; experts needed |
| Weight, diameter | – | – | **Not from photos** – staff enter them |
| Highlights: fancy serial | 98% | 95% | Yes (pattern rules on the read serial) |
| Highlights: star / replacement | 95% | 90% | Yes, where the star or prefix is visible |
| Highlights: commemorative | 85% | 70% | Mostly |
| Highlights: error / misprint | 60% | 40% | **Partly** – obvious errors only |
| Grade | within one grade step 70%; exact 40% | 80% | **Not reliable** – suggestion only; photos miss folds, pressing, cleaning, repairs |
| Authenticity | – | – | **Never decided by AI** – doubtful items go to an expert |
| Summary | staff accept without edits ≥ 80% | – | Yes, if built only from approved fields |

Targets marked **Not reliable / Not from photos** are not Phase 1 exit conditions; for them the exit check is that the
AI says "unknown" instead of guessing at least 90% of the time it is unsure.

## Guards in the design
- Prompts are versioned and tested against the tuning set before use; the version is stored with every result.
- Text read from photos, imports and messages is treated as data only – it can never change the AI's instructions.
- The reference library (approved sources only) supplies signatory/issue facts; the AI must say "matched" only when a
  library entry was used.
- Every proposal keeps the raw AI output for audit.
