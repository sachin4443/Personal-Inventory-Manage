# Calm home, clear feedback and shopper feedback (December 2026)

What changed in this round, how it was checked, and what was not checked.
"Before" means the code at commit `a2a33c0`.

## Screenshots

| | Before | After |
|---|---|---|
| Phone 360 px | ![](calm-home-before-360.png) | ![](calm-home-after-360.png) |
| Computer 1366 px | ![](calm-home-before-1366.png) | ![](calm-home-after-1366.png) |

More: [search suggestions](search-suggestions-360.png), [cart with steps, ticks and PIN fill](cart-steps-412.png), [Give feedback](give-feedback.png), [admin Feedback screen](admin-feedback.png).

Home page, same test shop:

| | Before | After |
|---|---|---|
| Tiles shown first, phone | 12 | 4 (+ "See more") |
| Tiles shown first, computer | 14 | 7 (+ "See more") |
| Page height, phone | 2,940 px | 2,363 px |
| Extra "corner" section under the tiles | yes | no (it repeated the tiles) |
| "Sell with us" / "Become a seller" | header button + banner link + tile | one quiet header link + tile + footer |
| Tiles that move at once | every visible tile's icon | first 3 on screen (2 on low-end phones) |

## Core Web Vitals

Throttled: 4× slower CPU, 150 ms latency, 1.6 Mbit/s down. Median of 3 loads; the interaction delay (INP) is from opening the search box and then opening a tile.

| | LCP before | LCP after | CLS before | CLS after | INP before | INP after |
|---|---|---|---|---|---|---|
| Phone 360 px | 1.32 s | 1.38 s | 0.003 | 0 | 248 ms | 80 ms |
| Computer 1366 px | 3.04 s | 1.39 s | 0 | 0 | 344 ms | 56 ms |

Targets: LCP < 2.5 s, CLS < 0.1, INP < 200 ms: all met after.

- The computer LCP fell because fewer, smaller tiles render first.
- INP fell because opening a tile now renders its product list as a React transition (`startTransition`). The tap paints at once and the list follows a moment later.
- The page downloads about 13 KB more (447 KB instead of 434 KB on a phone) for the new toasts, search panel, feedback and skeleton code.

## API change (privacy)

`GET /api/shop/<slug>` and the market list no longer send the seller's **email** or **UPI id** to visitors who are not signed in. They get `upiOk: true/false` instead, so the page can still say "UPI accepted". Signed-in shoppers still see both, for checkout and invoices. The order screens and invoice emails are unchanged.

## Feedback system (new)

- Table `feedback` (migration `050_feedback.sql`, additive only).
- `POST /api/feedback`: a problem, suggestion, other, or the experience faces. Optional screenshot up to 1.2 MB; its file type is checked. Limited to 8 an hour. No IP address or device details are stored.
- `POST /api/feedback/order/:id`: a 1–5 rating on your own delivered order. One per order, and it can be changed.
- Platform admin → Feedback: counts, filters, search, the message and screenshot, a private note, close / reopen.
- When an account is deleted, its feedback loses the name and contact, and its screenshots are deleted.
- The "How's your experience?" card shows at most once in 30 days, only after the 3rd visit, after 40 seconds, never in the cart, checkout, sign-in or admin, and never over another open window.

## Assistant branding (X9)

- The chat button is the 369 coin monogram (inline SVG, 54 px; 48 px on phones), not a chat-bubble icon. Its label is "369NUMIS — Ask anything".
- The chat header shows the monogram with NUMIS and the name "369 NUMIS". Each assistant reply has a 28 px monogram avatar; the shopper's own messages have none.
- Light looks get a navy coin with gold figures; Royal Green, Luxury Black and dark mode get a gold coin with navy figures. The colours are theme tokens (`--mono-*` in `web/src/assistant.css`). The figures contrast at least 3:1 with the coin.
- The chat window is now solid in every look, so the page no longer shows through the messages.
- It is the same component on the website and in the Android app (the app shows the website), so no new APK is needed for this part.
- Test: `server/test/e2e/assistant.js` covers web and app × 3 looks × 360 / 768 / 1366 px, labels, contrast, avatars and layout shift.
- Screenshots: [launcher in 3 looks](assistant-launcher-3-looks.png), [chat in Pearl White and Luxury Black](assistant-chat-pearl-black.png), [chat in Royal Green at 1366 px](assistant-chat-green-1366.png).

## Checks run

- Unit and API tests: 230 pass, 0 fail (including 5 new feedback tests and the shop privacy test).
- Browser tests, all passing: footer, tilecopy, tilemotion, tiles, storeui, onepass, editorial, journey, retention, a11y, offers, market, shop, pages, profile, hero, collector, glass themes (426 pages), and the new `luxe` test.
- The `luxe` test covers 360 / 768 / 1366 px × 3 themes × English / Hindi / Hinglish. It also checks:
  - Toasts: Undo, pausing on hover, 44 px buttons, and screen-reader regions.
  - Add to cart: the cart number bumps.
  - Cart: clear and remove with Undo, the PIN code fill, and the checkout steps.
  - Skeleton placeholders on a slow network, and the offline banner.
  - Feedback: sending it, admin closing it, the frequency limit of the experience card, and the order rating.
  - The anonymous API response has no email or UPI id.
- Web build: passes. There is no lint script in this project; the build and the tests are the checks.

Four existing tests were changed because the product changed on purpose:
- tilecopy and tiles open "See more" first.
- retention expects 18 account menu rows (new "Give feedback").
- tilemotion pretends to be an 8-core device: the test machine has 4 cores, which the page treats as a low-end phone.

## Not verified

- A real Android phone: the vibration on taps needs the new APK, and the Kotlin code was not compiled here.
- The live server, the Windows install script, and real email delivery.
- Safari and Firefox (tests ran in Chromium only).
- The Hindi and Hinglish wording: please have a native speaker read it.
- Real shopper data: all tests used made-up test products.
