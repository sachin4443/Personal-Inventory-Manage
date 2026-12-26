# 369 Numis Price Guides (Reference Library)

Two searchable coin price-guide ebooks, branded as the **369 Numis Price Guide**:

| Book | Years | Pages |
|---|---|---|
| British India Coins | 1835 – 1947 | 95 |
| Republic India Coins | 1950 – 2026 | 122 |

Price data: *Indian Coinage*, 12th edition (2025-26), by Sainath Reddappa. Used with permission.
This credit line is shown under every book and page. Keep the written permission on file.

## Where people find them

- **Web and app:** `/library` (book list + search) and `/library/<book>?p=<page>` (reader).
- Links: Account menu → Collector → *Price guides*, the footer (Collectors), the site map, the Help guide and the Glossary page.
- **Chat assistant:** a price question about a coin (a year or a denomination plus a word like *price, rate, value, kitna*) gets the guide's F / VF / XF / UNC estimates with the book and page, and a button that opens that page.
  - For "my coin" questions, it adds that the team cannot value the customer's own piece without seeing it, and offers WhatsApp and the team.

## Who can read them

- Admin → Assistant → **Price guides**:
  - *Show the price guides* (default on).
  - *Anyone, without signing in* (default **off**: signed-in customers and staff only).
  - *The assistant uses them for price questions* (default on).
- Pages are served from the server only after these checks (`/api/library/...`). They are marked `noindex` and `robots.txt` blocks `/library`, so search engines do not copy them.

## What the assistant quotes

- The books are scans, so the text was read with OCR. The assistant quotes a price row only when it reads cleanly:
  - one year inside the book's range;
  - prices for every condition column, rising from F to UNC;
  - not a description line (size, weight, metal…).
- About 157 rows pass this check. For anything else it names the page and links to it, without numbers.
- The AI may reword the answer, but a price that is not in the guide is rejected and the checked answer is used instead.
- Estimates differ by mint. The answer names the mint when the row has one, and says the page lists every mint.

## Rebuilding the books (only if the scans change)

Needs `pdfimages` (poppler-utils) and `tesseract` (with English), plus Python Pillow:

```bash
python3 scripts/library-build.py british-india "British india Coin book.pdf" server/library/british-india
python3 scripts/library-build.py republic-india "Republic india coin book.pdf" server/library/republic-india
python3 scripts/library-cover.py "British India Coins" "1835 – 1947" server/library/british-india/cover.webp
python3 scripts/library-cover.py "Republic India Coins" "1950 – 2026" server/library/republic-india/cover.webp
```

This writes `p001.webp …`, `ocr.json` and `cover.webp` per book. Page 1 (the original cover) is shown as the 369 Numis cover.
The Windows installer copies `server/library` with the rest of the server.

## Tests

- `server/test/library.test.js`: row reader, search, contents, access rules, the assistant's guide answers (rule and AI).
- `server/test/e2e/priceguides.js`: library page, search, reader (next / previous / arrow keys / page jump / contents / zoom) at 412, 1366 and 360 px in the three looks, and the chat link opening the right page.
