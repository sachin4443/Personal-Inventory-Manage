# Email delivery for 369numis.shop (codes in the inbox, not spam)

## Why codes go to spam today

DNS check of 369numis.shop on 25 Dec 2026 (public resolver):

| Record | Found |
|---|---|
| SPF (`TXT @ v=spf1 …`) | **none** |
| MX | **none** (the domain cannot receive mail) |
| DMARC (`TXT _dmarc`) | `v=DMARC1; p=quarantine; adkim=r; aspf=r; rua=mailto:dmarc_rua@onsecureserver.net;` (GoDaddy default) |
| DKIM | depends on the mail service: none set up yet |

DMARC says *quarantine* (= spam folder) for any email "From @369numis.shop" that passes neither SPF nor DKIM.
Nothing passes today, so codes sent "From @369numis.shop" go to spam. Codes sent through Gmail "From @gmail.com" avoid
that, but Gmail SMTP is meant for one person: it has daily limits, and customers see a Gmail address.

## The fix: a transactional email service that signs for your domain

Recommended: **Resend** (free plan: 3,000 emails a month, 100 a day; no card needed). Brevo, Zoho ZeptoMail and Amazon
SES also work: Admin → Email has a button for each.

### Steps (about 20 minutes plus DNS time)

1. Make an account at resend.com → **Domains → Add domain** → `369numis.shop`, region of your choice.
2. Resend shows 3 records. Add them in **GoDaddy → My Products → 369numis.shop → DNS → Add new record**:

   | Type | Name (Host) | Value | Priority |
   |---|---|---|---|
   | MX | `send` | `feedback-smtp.<region>.amazonses.com` (copy exactly from Resend; e.g. `feedback-smtp.us-east-1.amazonses.com`) | 10 |
   | TXT | `send` | `v=spf1 include:amazonses.com ~all` | – |
   | TXT | `resend._domainkey` | `p=MIGfMA0…` (the long key Resend shows: made for your domain, copy it exactly) | – |

   These sit on the `send.` subdomain and on `resend._domainkey`, so they do not touch anything else on the domain.
3. While checking, change the DMARC record (GoDaddy → DNS → the `_dmarc` TXT record → Edit) to:

   `v=DMARC1; p=none; rua=mailto:dmarc_rua@onsecureserver.net; adkim=s; aspf=r`

   (`p=none` = nothing is sent to spam while you test; keep GoDaddy's report address.)
4. In Resend press **Verify**. When all three are green: **API Keys → Create** (Sending access).
5. In 369numis: **Admin → Email (SMTP)** → press **Resend (recommended)** → paste the API key as the password →
   From address `no-reply@369numis.shop`, From name `369numis` → Reply-to: a mailbox you read (the domain has no inbox
   of its own) → DKIM selector `resend` → **Save**.
6. Press **Check my domain**: SPF, DKIM, bounce address and DMARC should all show ✅. Press **Test** to send yourself one.
7. **Bounces** (optional, recommended): Resend → Webhooks → Add endpoint `https://369numis.shop/api/mail/webhook/resend`,
   events `email.bounced` and `email.complained` → copy its signing secret (`whsec_…`) into Admin → Email → Save.
   Addresses that bounce or mark you as spam then get no more emails (codes still go: the person asked for one).
8. After a week with codes arriving in the inbox, set DMARC back to quarantine:

   `v=DMARC1; p=quarantine; rua=mailto:dmarc_rua@onsecureserver.net; adkim=s; aspf=r`

   and later, if the reports are clean, `p=reject`.

**Why `aspf=r` (relaxed) and `adkim=s` (strict):** Resend's bounce address is `send.369numis.shop`, so SPF passes for
the subdomain only — relaxed SPF alignment accepts that. DKIM signs as `369numis.shop` itself, so strict DKIM alignment
passes, and DMARC needs only one of the two.

### Only one SPF record

A domain may have only one `v=spf1` TXT record on the same name. The Resend one is on `send`, so it cannot clash. If
you later add another service on the root (`@`), merge into one record, e.g. `v=spf1 include:spf.brevo.com ~all`.

### Optional: MTA-STS and TLS reports

Not needed for delivery. If wanted later: `TXT _smtp._tls  v=TLSRPTv1; rua=mailto:<your mailbox>` (reports only).
MTA-STS also needs an HTTPS policy file at `mta-sts.369numis.shop`, so it is left out for now.

## What the app does now

- **Code emails**: subject "Your 369numis verification code" (the code is not in the subject), a plain-text part with
  the code, no images and no links; sent at once, with up to 3 quick tries if the mail service says "try later".
- **Other emails** (orders, invoices, reminders): same quick tries; if they still fail they wait in a queue and are tried
  again by the scheduler after 2, 5, 15, 30, 60 and 120 minutes. They carry a `List-Unsubscribe` header (to the
  reply-to address) — codes do not.
- **Log**: every send, failure, retry, bounce and complaint is kept (Admin → Email → Show sent emails). Repeated
  failures ring the site admins' bell (at most once an hour).
- **Safety**: a From address on Gmail/Yahoo/Outlook through another service is refused when saving (it would fail DMARC);
  Gmail itself is marked "testing only".

## Not checked here

- A seed test (sending to Gmail, Outlook and Yahoo test inboxes and reading the headers for `spf=pass dkim=pass dmarc=pass`)
  needs the real DNS records and a real Resend account, so it can only be done after steps 1–6. Then: send a code to a
  Gmail address → open it → ⋮ → **Show original** → all three should say PASS.
- The exact DKIM value and MX region come from your Resend account; they cannot be known in advance.
