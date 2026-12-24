# 04 – Permissions

All checks run on the server. The app and website only hide buttons; hiding is never the protection.

## Roles

| Brief role | Built from today's model | Scope |
|---|---|---|
| Owner / admin | business `owner` + site admin (`is_admin`) | Whole business; admin also the site settings |
| Scanner | new business role `scanner` | Scan, drafts, stock-take |
| Catalog editor | new business role `editor` (today `manager` comes closest) | Review queue, item records |
| Sales | new business role `sales` (today `staff`) | Customers, reservations, quotes, orders, invoices, leads, inbox |
| Accountant | new business role `accountant` (read-only finance; today `viewer` comes closest) | Documents, payments, reports – read and export only |
| Partner | account type `partner`, owner of its own business | Only its own store's data, within admin limits |
| Customer | account type `customer` | Own profile, orders, invoices, chat |

Existing roles stay valid: `manager` = editor + sales, `staff` = sales, `viewer` = read-only. A user can hold one role
per business.

## Role × action

✓ allowed · R read-only · O own records only · – not allowed

| Action | Owner | Scanner | Editor | Sales | Accountant | Partner (own store) | Customer |
|---|---|---|---|---|---|---|---|
| Scan items, drafts | ✓ | ✓ | ✓ | – | – | ✓ | – |
| Run whole-stock AI scan | ✓ | – | ✓ | – | – | ✓ (within AI limit) | – |
| Approve AI proposals, set grade | ✓ | – | ✓ | – | – | ✓ | – |
| Import product list | ✓ | – | ✓ | – | – | ✓ | – |
| Edit item record | ✓ | O (drafts) | ✓ | R | R | ✓ | – |
| See cost price, margin | ✓ | – | ✓ | ✓ | R | ✓ | – |
| Stock-take | ✓ | ✓ | ✓ | – | R | ✓ | – |
| Reserve / sell | ✓ | – | – | ✓ | – | ✓ | – |
| Issue / cancel invoice, credit note | ✓ | – | – | ✓ | R | ✓ | O (view own) |
| Record payment | ✓ | – | – | ✓ | R | ✓ | – |
| Tax rules | ✓ | – | – | – | R | – | – |
| Create offer | ✓ | – | ✓ | ✓ | – | ✓ (within admin limits) | – |
| Approve offer | ✓ | – | – | – | – | ✓ own store, within limits | – |
| Leads, outreach approval | ✓ | – | – | ✓ | – | ✓ | – |
| Inbox / chat hand-over | ✓ | – | – | ✓ | – | ✓ | O |
| Users and roles | ✓ | – | – | – | – | ✓ own staff | – |
| AI budget, providers, keys | admin | – | – | – | – | – | – |
| Audit log | ✓ | – | – | – | R | O | – |
| Backups / restore | admin | – | – | – | – | – | – |
| Rename / disable / delete store | – | – | – | – | – | ✓ (with OTP) | – |

## Sign-in hardening (Phase 1)
- Admins and owners: second step required (fingerprint/passkey or e-mail OTP) for sensitive actions: roles, tax
  rules, restore, AI keys, deleting items, cancelling invoices.
- "Sign out other devices" and a list of active sessions (sessions table exists).
- Account recovery: verified e-mail; if e-mail is lost, a support route with identity check by the owner (no
  self-service bypass).

## Tests (every phase)
For each role, an automated test calls every protected endpoint and expects 403 where the table says "–"; a partner
test tries to read another partner's items, documents, leads and chats by ID and must get 404/403.
