# "369NUMIS — Ask anything": the shop assistant

The chat button (the 369numis coin logo, also used in the chat header and beside each reply) opens an assistant that answers two kinds of question:

| Kind | Where the answer comes from | Label on the reply |
|---|---|---|
| Store: products, prices, stock, delivery, payment, returns, invoices, "where is my order" | The live catalogue, the delivery / payment / return rules the cart and checkout use, the signed-in shopper's own orders | **From our store** |
| Collecting: grading, proof, fancy and star notes, reading a note, signatories, mint marks, care, cleaning, history, starting out | Your own answers (Admin → Assistant), then the built-in guide (`server/src/services/numisKb.js`), and the AI's general knowledge when an AI service is set up | **Collector's guide** |
| A person is needed | WhatsApp support or the team (the chat goes to the staff inbox) | **From the team** |

## What it never does

- Show a seller's email, UPI id, bank details or phone number, or another customer's details or orders. Questions asking for them get a fixed answer and are logged as "Private data ask".
- Look up an order by a number, name or phone typed into the chat. It shows only the orders of the signed-in account.
- Give a valuation or a price estimate for the shopper's own piece, or say a piece is genuine, fake or certified. It explains what decides value or authenticity and offers WhatsApp support and the team.
- Make up a product, a price, stock, a charge or a policy. The AI's reply is checked: product ids must be ones the search found, every ₹ amount must be in the data it was given, and no email, UPI id or phone number (other than the support WhatsApp) may appear. If a check fails, the built-in answer is shown instead.
- Answer about things other than coins, notes, collecting, the store and the shopper's orders.

## How an answer is made (server/src/services/assistant.js)

1. **Language**: Devanagari → Hindi; Hindi words in Latin letters → Hinglish; otherwise English (the page language decides when the text does not).
2. **Fixed answers first**: rude words, private-data asks, "talk to a person", valuation and genuine-or-fake asks.
3. **Store rules** (English, Hindi and Hinglish wording): delivery charge and free-delivery amount, delivery time, returns, payment (pay after invoice), invoice, the shopper's orders, "complete my set".
4. **Product search**: the same search as the shop (all words in any order, small typos allowed, numbers exact) over published pieces, with price limits ("under ₹1000", "1000 se kam", "above 500"), notes / coins, British India, foreign and fancy numbers. On the home page it searches every shop; on a seller's page, only that shop.
5. **Guide**: your answers and the built-in ones are scored by their key words; a question ("what is…", "kya hota hai") goes to the guide, a bare name with pieces in the shops shows the pieces.
6. **AI (optional)**: when Admin → Assistant → "Use the AI service" is on and a service is set up in Admin → AI, the AI words the reply from the store facts, the products found, the guide entries and the shopper's own orders, and returns a confidence. Low confidence adds the WhatsApp and team buttons and logs the question. AI calls count under "Shop assistant" in AI usage and respect the monthly budget. Each chat can make 20 AI calls per 10 minutes; past that it uses the built-in answers.
7. **Next step**: every reply ends with product cards, a "Read more" link, or WhatsApp / team buttons.
8. **Cache**: general guide answers (no products, no orders) are kept for 12 hours per language; editing your answers clears it.

## Questions it could not answer

Logged in `assistant_unanswered` with a reason: Did not know, Not sure, Off topic, Valuation ask, Genuine or fake?, Private data ask, AI failed. Only the question text, language and shop are kept (no name, IP address or device). In Platform admin → Assistant → Questions, **Add an answer** turns one into your own answer (it is used from then on) and marks it answered; **Dismiss** hides it.

## Admin → Assistant

- **Questions**: the list above.
- **Your answers**: question, words that point to it (any language, comma separated), answer in English and optionally Hindi and Hinglish, an optional "Read more" link (a page of this site or an https:// address), on/off. Yours are read before the built-in guide, so an answer with the same question replaces the built-in one.
- **Built-in guide**: read-only; "Use as a starting point" copies one into a new answer of yours.
- **Settings**: use the AI service or only the built-in answers; the WhatsApp support number (empty: the footer's WhatsApp, then its phone; the default is 7775811068).
- **Try it**: ask as a visitor would, in any of the three languages; nothing is logged.

## Chat window (web/src/pages/ShopChat.jsx)

- Opens with a welcome and starter prompts in two groups: Store help (Track my order, Find notes under ₹500, delivery charge, return policy) and Learn (UNC, starting a collection, fancy numbers, storing notes). No form to fill first; name and contact are optional under a fold.
- Replies stream in (`POST /api/chat/thread/ask`, server-sent events: user, thinking, meta, delta, done, error). The reply is checked and saved before any of it is sent, so a closed page still keeps it. Without streaming support the same answer comes from `POST /api/chat/thread/messages`.
- Typing dots, a "Retry" button on errors, product cards (photo, name, year · grade, price, MRP, In stock / Reserved / Sold out), WhatsApp (opens in a new tab with the question filled in) and "Talk to the team".
- Signed-in shoppers get their open chat back on any device (`GET /api/chat/:slug/mine`).
- Keyboard: focus goes to the message box on open; Esc closes and returns focus to the button; all buttons are at least 44 px. The finished reply is announced once to screen readers (the streaming text is not read word by word).
- Theme colours in Pearl White, Royal Green and Luxury Black; motion stops with "reduce motion".

## Notes for the team

- The Hindi and Hinglish texts of the built-in guide and the store answers were written for this app and should be read once by a native speaker.
- The facts in the built-in guide (grades, mint marks, history dates) are general numismatic knowledge; check them against your own references and correct any with your own answer if needed.
- If the site sits behind IIS, streaming needs response buffering off for `/api/chat/thread/ask` (the server sends `X-Accel-Buffering: no` and `Cache-Control: no-transform`). If IIS still buffers, the reply simply appears all at once.
- Privacy: the chat stores the messages and, if given, the name and contact a visitor typed. Ask a professional whether your privacy notice should mention the chat log and the AI service.

## Screenshots

- `docs/assistant-cards-3-looks.png`: "Find notes under ₹500" in Pearl White, Royal Green (app) and Luxury Black, 360 px.
- `docs/assistant-guide-and-hindi.png`: a valuation ask (honest answer with WhatsApp and team buttons) and a delivery question in Hindi.
- `docs/admin-assistant.png`: Platform admin → Assistant.
