# SEO – what the site does, and what you do

Nothing here promises a ranking. Everything is built from the real product, seller, price and stock data; nothing is invented.

## Built into the site

| What | Where |
|---|---|
| Unique title, description, canonical link and `robots` for every public page | server, `src/services/seo.js` (`pageMeta`) |
| Product address `/shop/<shop>/p/<id>-<name>`; old or changed addresses answer **301** to it | same |
| JSON-LD: Organization, WebSite, ItemList (home); Product + Offer (price, INR, stock, seller, condition) + BreadcrumbList (product); CollectionPage (collections); Article (Learn) | same |
| Seller shown on every product: **Sold by 369numis.shop**, or **Listed on 369numis.shop · Sold by <partner>** | product page |
| Photos with descriptive names `/img/<shop>/<id>/<name>-front.jpg` and alt text "name, country, year – front / back" | sitemap, JSON-LD, feed, product page |
| Collection pages `/collection/british-india`, `fancy-number-notes`, `rare-coins`, `old-banknotes`, `foreign-coins-banknotes`, `proof-and-unc-sets` (empty ones are `noindex`) | site |
| `/sitemap.xml` (with images, lastmod), `/robots.txt`, `/feeds/google-products.xml` (Merchant Center) – all update by themselves | site |
| `noindex` on sign-in, cart, account and the whole back office; 404 for products that are gone | site |
| Learn articles `/learn` (author, dates, sources) | Admin → SEO & Google → Articles |
| Search Console / Bing verification codes, GA4 ID (loaded only on shop pages; orders send `generate_lead`) | Admin → SEO & Google → Setup |
| Product SEO health score (photos both sides, description, price, country, year, category, unique name) | → Health |
| Record of name / description changes with old → new address | → Changes |
| Backlink outreach list (site, type, contact, status, our page, link, anchor, dates; won / lost / referring sites / follow-ups due) | → Backlinks |

## Your steps (once)

1. **Search Console**: add `https://369numis.shop` (URL prefix) → HTML tag → paste in Admin → SEO & Google → Setup → Save → Verify. Then *Sitemaps* → `sitemap.xml`.
2. **GA4**: create a web data stream, paste the `G-…` ID, save. In GA4 mark `generate_lead` as a key event.
3. **Merchant Center** (optional): verify and claim the site, set shipping and return policy, then *Products → Feeds → Add → Scheduled fetch* with `https://369numis.shop/feeds/google-products.xml`. Products go as condition *used*, without GTIN (`identifier_exists = no`). Check the *Diagnostics* tab after a day; some collectibles (antiquities) may not be allowed – follow Google's policy and Indian law (Antiquities and Art Treasures Act: items over 100 years old need care).
4. Bing Webmaster Tools: import from Search Console, or paste its code.

## Keyword → page map (start here; check real volumes in Search Console / Keyword Planner)

| Search intent | Page |
|---|---|
| 369numis, 369 numis shop | home |
| buy old indian coins online, rare indian coins | `/collection/rare-coins` |
| british india coins for sale, king george coins | `/collection/british-india` |
| old indian currency notes, old banknotes for sale | `/collection/old-banknotes` |
| 786 note, fancy number note, solid number note | `/collection/fancy-number-notes` |
| foreign coins / banknotes for collectors | `/collection/foreign-coins-banknotes` |
| proof set india, unc coin set | `/collection/proof-and-unc-sets` |
| specific item ("1 rupee 1940 king george vi") | the product page |
| how to read banknote grades, what is a star note | `/corner`, Learn articles |

One intent → one page. Don't write the same topic in two articles.

## Content plan (Learn) – write, check facts, cite sources, then publish

1. How to read an Indian banknote (governor signature, prefix, inset letter, star notes)
2. Banknote and coin grades UNC → G, with photos
3. Fancy serial numbers explained (786, solid, ladder, radar, repeater)
4. British India coins: the main series and how to tell them apart
5. Mint marks on Republic India coins
6. Storing and caring for notes and coins
One good article a month beats ten thin ones.

## Backlinks – earned, not bought

Targets, in order: numismatic societies and clubs, coin/banknote publications and blogs, museum and currency-history resources (resource pages), collector forums' *resource* sections (not spam posts), relevant local business listings. Ways: offer a useful Learn article to a resource page, suggest a replacement for a broken link, ask for a link where 369numis is already mentioned, give an interview or original data (e.g. what collectors look for).
Never: paid links, PBNs, link farms, bulk directories, comment/forum spam, exact-match anchor stuffing. Track each contact in Admin → SEO & Google → Backlinks. 100 relevant links are worth more than 10,000 spam links.

## Monthly report (fill from Search Console, GA4 and the Backlinks tab – never estimate)

Indexed pages · clicks / impressions / CTR / position (brand vs non-brand) · orders from organic search · links won / lost / referring sites · Health: average score and products below 80 · Core Web Vitals report · next month's 3 priorities.

## Agent-friendly (AI assistants and in-browser agents)

- **Server-rendered pages**: product, collection, deal, shop and Learn pages carry their full content in the HTML
  (the app replaces it once it starts), so crawlers and agents need no JavaScript.
- **`/llms.txt`** (llmstxt.org format): what the site is, its live collections and deal pages, help/terms/contact,
  the agent tools and contact details – only sections that have products and fields the admin filled in.
  **`/llms-full.txt`** adds every public product with price and stock state.
- **Structured data**: Organization (logo, `sameAs` = the footer's Facebook/Instagram/YouTube/X links, contactPoint)
  on the home and product pages; WebSite with a **SearchAction** (`/?q={search_term_string}`); Product with price,
  availability, grade and specifications; BreadcrumbList. Check a page at https://search.google.com/test/rich-results
  after deploying.
- **WebMCP tools** (`web/src/lib/webmcp.js`): in a browser that offers `navigator.modelContext`, the page registers
  four **read-only** tools – `search_products`, `get_product`, `list_collections`, `get_policies`. They call the
  public API **without cookies**, so an agent sees exactly what an anonymous visitor sees (no account, orders,
  addresses, cost prices, stock counts or seller contact details). Other browsers never download this code.
  Data: `/api/tools/search` and `/api/tools/collections` (live, same queries as the shop) plus the existing product
  and help/terms endpoints.
- **Limits and monitoring**: agent calls (header `X-Agent-Tool` or `/api/tools/*`) are limited to 60 a minute per
  address, logged one line each (`[agent] …`, address hashed) and counted; admins see the counts at
  `GET /api/admin/agent-tools-usage`.
- **Not built yet (on purpose)**: action tools such as add_to_cart or track_order. They would need the shopper's own
  sign-in and a confirmation each time; ask before adding them.
- Tests: `server/test/agentready.test.js`, `server/test/e2e/webmcp.js`.
