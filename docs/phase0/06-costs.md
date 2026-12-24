# 06 – Monthly cost estimate

All figures are **estimates** with stated assumptions. Real costs will show in Admin → AI usage (from Phase 1, every
AI call is logged with its tokens and cost). Provider prices change; check the provider's pricing page before
deciding, and set the monthly cap in Admin.

## What already costs nothing extra
| Item | Today |
|---|---|
| Hosting | The owner's own Windows server – electricity and internet only |
| Domain + SSL | Domain renewal yearly; SSL free (win-acme / Let's Encrypt) |
| E-mail | Owner's Gmail with an app password – free within Gmail's daily sending limit (fine for OTPs, approvals, order mails; **not** for bulk marketing) |
| Database, backups | On the same server |

## AI (the main variable cost)

Assumptions per item read: 2 photos + instructions ≈ 3,000–5,000 input tokens, ≈ 800 output tokens.

| Use | Volume assumption | Cost driver |
|---|---|---|
| Whole-stock scan (one-off) | number of items in stock (e.g. 2,000) | 1 read per item; retries on failure |
| New items | e.g. 300 a month | 1 read each |
| Re-checks after staff edits | e.g. 10% of items | small |
| Chatbot (Phase 4) | e.g. 1,000 chats × 6 messages | short text messages, no photos |
| Lead drafts (Phase 4) | e.g. 200 drafts | short text |
| Market price checks (Phase 5) | items × recheck frequency; web search costs extra | depends on sources |

Order of magnitude: with a "fast/flash" class model, an item read costs well **under ₹1**; with a top model it can cost
**a few rupees**. A 2,000-item whole-stock scan is therefore roughly ₹1,000–₹10,000 one-off depending on the model, and
normal monthly use fits the proposed **₹3,000 cap** with a fast model. These numbers will be replaced by measured cost
after the first 50 test reads in Phase 1.

Budget control (Phase 1): monthly cap in Admin, per-feature split, warning at 80%, batch scans stop at the cap,
per-user AI access (exists today).

## Optional paid services (not used until the owner approves)

| Service | Purpose | Needed for | Notes |
|---|---|---|---|
| WhatsApp Business API (via a provider) | Chatbot / messages on WhatsApp | Phase 4, if WhatsApp is chosen | Per-conversation charges + provider fee; templates need approval; opt-in rules |
| Transactional e-mail service | Higher sending limits, better delivery | When Gmail limits are hit | Free tiers exist |
| SMS with DLT registration | SMS OTP / alerts | Only if SMS is wanted | Sender and template registration in India |
| Payment gateway | Online card/UPI collection | Only if wanted (today: pay after invoice) | % per transaction; we never store card details |
| Off-site backup storage | Copy of backups away from the server | Recommended in Phase 1 | Small monthly fee, or a second disk / owner's cloud drive |
| Google Play developer account | Play Store listing | Only if Play distribution is chosen | One-time fee |
| Market price data | Licensed price history | Phase 5 | Depends on the source; many forbid scraping |
