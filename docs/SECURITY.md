# Security notes

## Secrets

- The **database password, Gmail app password and SECRET_KEY live only in `C:\SeetaramHisab\config.env`** on the server.
  - The installer writes this file and makes it readable only by Administrators and SYSTEM.
  - It is in `.gitignore` and is never committed.
- An SMTP password entered in **Admin → Email** is stored in the database encrypted with AES-256-GCM, using a key derived from `SECRET_KEY`. Admin pages never send it back to the browser.
- If a password was ever shared in a chat or an email, change it:
  - Create a new Gmail app password and delete the old one.
  - Change the PostgreSQL password, then run `install-server.bat -Reconfigure`.

## Sign-in

- **Email code (OTP).**
  - The code has 6 digits and is valid for 10 minutes; the admin can change this.
  - Only a hash of the code is stored.
  - You get 5 attempts per code, and must wait 30 seconds before asking for a new one.
  - There are rate limits for each email address and each IP address.
- **PIN.**
  - 4–6 digits, stored with scrypt.
  - Easy PINs such as 1234 or 0000 are refused.
  - After 5 wrong tries the PIN is locked for 15 minutes.
- **Fingerprint in the Android app.** A random device secret, stored hashed on the server. On the phone it is protected by a Keystore key that needs a fingerprint. See ANDROID.md.
- **Fingerprint / passkey in the browser.** WebAuthn: the server keeps only the public key and checks the signature counter.
- **Sessions.**
  - A random token in an HttpOnly, SameSite=Lax cookie. The cookie is Secure on HTTPS.
  - Only a hash of the token is stored.
  - Sessions expire after 60 days; the admin can change this.
  - Users can see and end their sessions. Disabling a user ends all of that user's sessions.
- **CSRF.** Every API call that changes data must send the `X-SH: 1` header. Browsers cannot add this header to cross-site requests without CORS, and the server allows none.

## Data access

- Every business is separate. Each request is checked against the user's membership and role:
  - **viewer**: can only look.
  - **staff**: adds records.
  - **manager**: also edits and deletes.
  - **owner**: also settings, backup and team.
- Uploaded files are checked by their content (magic bytes), not by their name. They are served only to members of the business.
- Public catalogue links show only the chosen items: name, photos, and price and stock if allowed. The owner can turn a link off.
- Admin pages are for site admins only. The first user to register becomes the admin.

## Online shop and analytics

- The public shop API (`/api/shop/:slug`) shows only items that are **active** and **published** (private items are never served, not even by direct link), and only the sale price, stock, details and photos. Cost price, location and notes are never sent. The owner can close the shop, which turns off the shop and product links. The website home page shows the shop chosen under Admin → Website home page (only an open shop), and can be switched back to the login page.
- The shop link uses a random slug unless the owner chooses one.
- Customers can sign up **without an email code** (name, mobile, email) as a **customer account**: no business and no access to any business data. Signing up with an email that already has an account is refused, so nobody can open another person's account by typing their email. To sign in again later a customer uses a PIN (set after signing up) or an email code. New sign-ups are limited to 10 an hour per network.
- A new business (partner) account gets **no business, items, bills or khata** until the site admin approves its request. The pending account is a plain customer account. Only site admins can list, approve or reject requests; an approved partner's business is separate from every other business. The first account on a new server (the site admin) is the only one that gets a business without approval; invited staff join only the business that invited them.
- Checkout can create the customer account with an optional PIN (same PIN rules as everywhere: 4–6 digits, no easy PINs). The saved address is only shown to its own account.
- An order shows no invoice to the customer until the business publishes it; the invoice PDF route checks this.
- A customer sees only their own orders and invoices. Order totals and stock are checked on the server; prices sent by the browser are ignored.
- Analytics stores a random visitor id cookie (`sh_vid`), the path, the referring site's host, and the device type. No IP address, name or email is stored for visitors. Known bots are not counted, and tracking is rate-limited.

## Server

- Node listens on `127.0.0.1` only. The internet reaches it only through IIS, over HTTPS after win-acme.
- Security headers are set with helmet, including a strict Content-Security-Policy.
- The app makes nightly backups. Before every restore or "clear data" it makes a safety backup.
