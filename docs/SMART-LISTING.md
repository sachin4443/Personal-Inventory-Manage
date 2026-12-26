# 369numis AI Smart Listing

One workflow on Add / Edit product: **Photos → Enhance → Recognise → Details → Condition → Description & SEO → Price & stock → Preview → Publish**.

## The 9 steps

- A step bar at the top shows progress. Each step gets a tick when it has what it needs. Tap any step to jump to it.
- "One step at a time" shows a single step, with Back and Next. Moving between steps never loses anything.
- **Draft on this device.** The whole listing, including the photos and edited copies, is kept in this browser while you work. After a reload or a crash you get Resume / Start fresh. The draft is cleared once the product is saved.
- **Save as draft** keeps the product private ("Under review", not in the shop). Products → "Drafts to review" lists them. **Publish now** puts it in the shop.

## Photos and the photo studio

- Gallery (many photos at once), Camera, or drag and drop. Up to 10 per product (the admin can set fewer).
- Tags: Front / Back / Detail / Collage. The cover goes to the AI as the front.
- **Quick checks on the phone, before upload:** blurred, too dark, or the same photo twice. These are warnings only.
- **Studio** (the slider icon on a photo):
  - Auto studio finds the item, straightens it, crops it and gives it a clean white background.
  - Rotate, straighten, crop, brightness, contrast and warmth.
  - Background colour (white, ivory, black, navy or grey; this needs Auto studio first).
  - AI enhance improves glare, shadows and clarity using the Gemini image model.
  - Hold the photo to see the original.
- **Collage:** front and back, side by side, stacked or in a grid. It is added as one more photo.
- **Watermark:** a small "369NUMIS" mark, bottom-left, on the shop copy. The admin can turn it off or change the text.
- **The original photo is never changed.** Every edit, collage or watermark is a separate copy. The untouched original is saved next to it and is never shown in the shop. The server only removes hidden location and camera details from the original, without re-encoding it.

## Recognition (AI)

- The AI reads up to 6 photos together and suggests:
  - type, country, period, ruler, issuer, denomination, currency, year, signatory, serial and prefix, mint mark and script;
  - what the front and back show;
  - a short history;
  - visible condition;
  - title, summary, description, keywords, search title and description, and photo alt text.
- **Confidence** (high / medium / low) is shown, along with any photo problems the AI saw (blurred, glare, cut off, back missing…).
- **Needs verification.** These are offered with Use / Dismiss and are never filled in for you:
  - fields the AI marks as unsure;
  - every identification field, when confidence is below the admin's level;
  - the grade;
  - any gold or silver content.
- **Authenticity rules, enforced on the server.** Before anything reaches the form, sentences or words claiming any of these are removed:
  - authentic / genuine / certified / guaranteed;
  - a PCGS / NGC / PMG or MS-65-style grade;
  - rare / scarce / valuable / worth / investment;
  - gold or silver.
- **New wording:** Title / Description / Tags / SEO. Only that part is rewritten; the rest stays as it is.
- The same photos are never read twice: the answer is reused for 30 minutes.

## Condition

- The AI lists what it can see (wear, folds, toning, spots…) and writes a short note ending "Preliminary visual note – not a certified grade."
- You pick the grade yourself.

## Price suggestion

- **Only from real data:**
  - your sales in the last two years;
  - your current listings;
  - other sellers' listings that are visible in the 369numis market.
- Items must have the same denomination, plus the same country and year when those are filled in.
- It shows low, median and high, with every source and its date.
- With nothing similar, it says so and suggests no number. You always decide the price.

## Duplicates

- The Preview step warns when the same serial number (spaces ignored) is already in your stock.
- It also warns about the same denomination and year, and adds when grade or prefix also match.

## AI Bulk Smart Listing

- Products → Import & photos → AI Bulk Smart Listing, or the menu.
- Pick up to 100 photos, grouped one per item or front + back, in the order picked.
- Start makes one private draft per item. The AI reads it, the photos are uploaded (watermarked when on), and you see progress per item, with Pause, Retry and Review.
- Nothing is published: open each draft from "Drafts to review", check it and publish.

## Admin → AI Smart Listing

- Turn on or off: recognition, descriptions, SEO, condition assistant, price suggestions and AI photo enhancement.
- Watermark on/off and its text.
- Photos per product, photos the AI reads, and AI readings per user per day.
- The confidence level needed before fields are filled in.
- A description template (`{country}`, `{denomination}`, `{year}`).
- The categories the AI may choose.
- Use in the last 30 days.
- Who may use AI at all is still Admin → Users → AI on/off. Costs and the monthly budget are in Admin → AI usage.

## Not done (honest list)

- Perspective (keystone) correction is only through AI enhance; there is no manual four-corner tool.
- Background removal is a flood fill from the edges (works on plain, light backgrounds). Busy backgrounds need AI enhance.
- No scheduled publishing.
- No change to the Android camera itself: the app uses the same web form and the phone's own camera screen.
- Recognition quality depends on the AI service and the photos. Nothing here was tested against real AI answers or a real phone. The tests use faked AI answers.
