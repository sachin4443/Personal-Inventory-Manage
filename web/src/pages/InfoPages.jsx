import React, { useEffect, useState } from 'react';
import { PH } from '../lib/placeholders';
import { Link } from 'react-router-dom';
import { HelpCircle, FileText, MessageCircle, Mail, RotateCcw, Phone, MapPin, Send, CheckCircle2, BookOpen } from 'lucide-react';
import { get, put, post } from '../api';
import { useApp } from '../store';
import { Btn, Input, Spinner, useLoad, useAction, Seg } from '../ui';
import { PlainTop } from '../components';
import { headingId } from '../lib/siteLinks';

/* Help and Terms & Conditions pages of the website. The admin can rewrite them (Admin → Help & T&C);
   until then the text below is shown. Simple format: "# " heading, "- " point, empty line = new paragraph. */

export const DEFAULT_PAGES = {
  corner: `# Collector's Corner
Short guides for new and experienced collectors. They are general information, not a valuation or a certificate.

# Reading a banknote
- **Governor's signature** – every Indian note carries the signature of the RBI Governor of its time. The same note with a different signature is a different variety.
- **Serial number** – a prefix (numbers and letters) and a running number. Collectors look for special numbers (see Fancy numbers below).
- **Inset letter** – some notes have a letter (A, B, C, E, L, R…) in the number panel; it shows the press series.
- **Star notes** – notes with a ★ in the number panel are replacement notes, printed in place of faulty ones. They are made in smaller numbers.
- **Year** – newer Indian notes print the year on the back; older ones are dated by the governor and design.

# Grades, from best to worn
- **UNC** (uncirculated) – as issued: sharp corners, no folds, original crispness.
- **aUNC** (almost UNC) – a light handling mark or a corner touch, no real fold.
- **XF / EF** (extremely fine) – one or two light folds, still crisp and bright.
- **VF** (very fine) – a few folds, some softness, clean.
- **F** (fine) – clearly used, several folds, design all visible.
- **VG / G** – heavy wear; collected mainly for rare dates or varieties.
- A pinhole, tear, stain, tape or writing lowers the grade. Ask the seller for close-up photos when in doubt.

# Fancy numbers
- **786** – the number 786 anywhere in the serial, popular as a lucky number.
- **Solid** – all digits the same, like 777777.
- **Ladder** – digits in order, like 123456 or 654321.
- **Radar** – the same read from both ends, like 123321.
- **Repeater** – a block repeated, like 123123.
- **Low number** – 000001 to 000100.
- **Round** – ends in many zeros, like 500000.
- Open the **Fancy numbers** collection on the home page to see notes with special serial numbers.

# Coins: what to look at
- **Metal** – silver, copper, nickel, aluminium and others; old silver coins are often weighed to check them.
- **Mint mark** – a small mark (for example a dot, diamond or letter) shows where the coin was struck.
- **Year and variety** – some years and die varieties were struck in small numbers.
- **Never clean a coin.** Cleaning removes the original surface (patina) and lowers its value.

# Caring for your collection
- Hold notes and coins by the edges, with clean dry hands.
- Keep notes flat in acid-free sleeves or albums; do not use rubber bands, clips or tape.
- Keep coins in holders or flips meant for coins.
- Store away from damp, heat and direct sunlight.

# Buying wisely
- Look at both sides – every product here can show the front and the back.
- Compare grade and price, and ask the seller on WhatsApp if anything is unclear.
- Keep your invoice; it is your record of the purchase.`,
  help: `# How to buy
- Open a product and tap **Buy now**, or tap the cart button on any product to add it. Add as many as you like.
- Open the cart and tap **Checkout**. Enter your name, mobile and address. Your account is made with your email.
- The shop checks your order and sends the invoice with delivery charge. You see it in **My account → Orders**.
- Pay by UPI after you get the invoice. Then the shop sends your order.

# Payment
- You pay only after the shop confirms the order and sends the invoice.
- Pay by UPI from the invoice page, or as the shop tells you on WhatsApp / phone.

# Delivery
- Items are packed with care and sent by post / courier. The delivery charge is shown on the invoice.
- You can see the order status (Confirmed, Shipped, Delivered) in My account.

# My account
- Sign in with your email and PIN (or the code sent to your email).
- See your orders and invoices, download invoices, and change your address in **My account**.

# Need help?
- Message the shop on WhatsApp from any product page, or call the number on the shop page.`,
  terms: `# Terms & Conditions
By using this website and placing an order you agree to these terms.

# Products
- Notes and coins are collectibles. Photos show the actual piece or a piece of the same kind; small differences in colour can happen.
- Grades (like UNC, XF, VF) are the seller's honest opinion.

# Orders and prices
- An order is a request. It is final only when the shop confirms it and sends the invoice.
- The shop may cancel an order if the item is not available, the price is wrong, or payment is not received. Any money paid is returned.
- Prices are in Indian Rupees. Offers are valid only for the time shown.

# Payment
- Pay only to the UPI ID / account shown on the invoice.

# Delivery
- Delivery time depends on the courier and your location. The shop is not responsible for delays by the courier.
- Please check the parcel when you receive it and tell the shop within 48 hours if something is wrong.

# Returns
- Collectibles are returned only if the item is different from the one ordered or damaged in transit. Send an unboxing video within 48 hours.

# Partners
- Products are sold by partner shops. Each partner sends its own invoice and is responsible for its products.

# Privacy
- We keep your name, email, mobile and address only to deliver your orders. We do not sell your data.

# Contact
- For any question, message the shop on WhatsApp or email us.`
};

/** Shows the simple text format: "# " heading, "- " point, **bold**. */
export function RichText({ text }) {
  const blocks = String(text || '').replace(/\r/g, '').split(/\n{2,}|\n(?=# )/);
  const inline = (s) => s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (/^\*\*.+\*\*$/.test(p) ? <b key={i}>{p.slice(2, -2)}</b> : p));
  return (
    <div className="rich">
      {blocks.map((b, i) => {
        const lines = b.split('\n').filter((l) => l.trim());
        const out = [];
        let pts = [];
        const flush = () => { if (pts.length) { out.push(<ul key={'u' + out.length}>{pts.map((p, k) => <li key={k}>{inline(p)}</li>)}</ul>); pts = []; } };
        for (const l of lines) {
          if (/^#\s/.test(l)) { flush(); { const h = l.replace(/^#\s+/, ''); out.push(<h2 key={'h' + out.length} id={headingId(h)}>{inline(h)}</h2>); } }
          else if (/^[-•]\s/.test(l)) pts.push(l.replace(/^[-•]\s+/, ''));
          else { flush(); out.push(<p key={'p' + out.length}>{inline(l)}</p>); }
        }
        flush();
        return <React.Fragment key={i}>{out}</React.Fragment>;
      })}
    </div>
  );
}

export function InfoPage({ kind }) {
  const { settings } = useApp();
  const d = useLoad(() => (kind === 'contact' ? Promise.resolve({}) : get('/pages/' + kind)), [kind]);
  const title = kind === 'help' ? 'Help' : kind === 'contact' ? 'Contact us' : kind === 'corner' ? "Collector's Corner" : 'Terms & Conditions';
  const name = settings?.branding?.appName || '';
  useEffect(() => { document.title = `${title} – ${name}`; if (!window.location.hash) window.scrollTo(0, 0); }, [title, name]);
  // a link to one part (/terms#returns, /corner#fancy-numbers): go there once the text is in
  const loaded = !!(d.data || d.error);
  useEffect(() => {
    const id = decodeURIComponent((window.location.hash || '').slice(1));
    if (!id || !loaded) return;
    requestAnimationFrame(() => { const el = document.getElementById(id); if (el) { el.scrollIntoView({ block: 'start' }); el.setAttribute('tabindex', '-1'); el.focus({ preventScroll: true }); } });
  }, [loaded, kind]);
  return (
    <div className="info-page">
      <PlainTop title={title} />
      <div className="info-tabs">
        <Link to="/help" replace className={kind === 'help' ? 'on' : ''}><HelpCircle size={16} />Help</Link>
        <Link to="/contact" replace className={kind === 'contact' ? 'on' : ''}><Mail size={16} />Contact us</Link>
        <Link to="/corner" replace className={kind === 'corner' ? 'on' : ''}><BookOpen size={16} />Collector's Corner</Link>
        <Link to="/terms" replace className={kind === 'terms' ? 'on' : ''}><FileText size={16} />Terms</Link>
      </div>
      {kind === 'contact' ? <ContactUs /> : <main className="info-body card pad">
        {!d.data && !d.error ? <Spinner /> : <RichText text={(d.data && d.data.text) || DEFAULT_PAGES[kind]} />}
        {kind === 'terms' && <div className="small mt2">Want your account or store deleted? <Link to="/delete-account">Ask here</Link>.</div>}
        {d.data?.updatedAt && <div className="tiny t-muted mt2">Last updated {new Date(d.data.updatedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</div>}
      </main>}
      <div className="center mt mb"><Link className="btn secondary" to="/">Back to shop</Link></div>
    </div>
  );
}

/** Contact us: the shop's own WhatsApp / phone / email (from the home shop's details) and a message form that reaches the admin. */
function ContactUs() {
  const shop = useLoad(() => get('/shop').then((h) => (h && h.slug ? get('/shop/' + h.slug) : {})).catch(() => ({})), []);
  const sh = shop.data?.shop || {};
  const [f, setF] = useState({ name: '', email: '', phone: '', subject: '', message: '', website: '' });
  const [sent, setSent] = useState(false);
  const [busy, run] = useAction();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const send = (e) => { e.preventDefault(); run(async () => { await post('/contact', f); setSent(true); }); };
  const wa = sh.whatsapp ? String(sh.whatsapp).replace(/[^\d]/g, '') : '';
  return (
    <main className="info-body contact-wrap">
      <section className="card pad contact-ways">
        <h2>Talk to us</h2>
        <p className="t-muted small">Questions about a coin or note, an order, delivery, or selling with us – we are happy to help.</p>
        {wa && <a className="contact-way" href={`https://wa.me/${wa}?text=${encodeURIComponent('Namaste, I have a question.')}`} target="_blank" rel="noreferrer"><MessageCircle size={20} /><span><b>WhatsApp</b><small>Fastest reply</small></span></a>}
        {sh.phone && <a className="contact-way" href={`tel:${sh.phone}`}><Phone size={20} /><span><b>{sh.phone}</b><small>Call us</small></span></a>}
        {sh.email && <a className="contact-way" href={`mailto:${sh.email}`}><Mail size={20} /><span><b>{sh.email}</b><small>Email</small></span></a>}
        {sh.address && <div className="contact-way"><MapPin size={20} /><span><b>Address</b><small>{sh.address}</small></span></div>}
        {!wa && !sh.phone && !sh.email && !shop.loading && <p className="small t-muted">Send us a message with the form.</p>}
        <p className="small t-muted mt">Answers to common questions are on the <Link to="/help">Help</Link> page.</p>
      </section>
      <section className="card pad">
        {sent ? (
          <div className="center contact-sent"><CheckCircle2 size={40} /><h2>Message sent</h2><p className="t-muted">Thank you. We will reply to <b>{f.email}</b> soon.</p>
            <button type="button" className="btn secondary mt" onClick={() => { setSent(false); setF({ ...f, subject: '', message: '' }); }}>Send another message</button></div>
        ) : (
          <form onSubmit={send} noValidate>
            <h2>Send a message</h2>
            <Input label="Your name" value={f.name} onChange={set('name')} autoComplete="name" required maxLength={80} placeholder={PH.name()} />
            <Input label="Email" type="email" value={f.email} onChange={set('email')} autoComplete="email" required maxLength={120} placeholder={PH.email()} />
            <Input label="Mobile (optional)" type="tel" value={f.phone} onChange={set('phone')} autoComplete="tel" maxLength={20} placeholder={PH.phone()} />
            <Input label="Subject" value={f.subject} onChange={set('subject')} required maxLength={120} />
            <Input as="textarea" rows={5} label="Message" value={f.message} onChange={set('message')} required maxLength={3000} />
            <input className="hp-field" tabIndex={-1} autoComplete="off" aria-hidden="true" value={f.website} onChange={set('website')} name="website" />
            <Btn type="submit" busy={busy} className="block"><Send size={16} />Send message</Btn>
          </form>
        )}
      </section>
    </main>
  );
}

/** Admin → Help & T&C */
export function PagesAdmin() {
  const [kind, setKind] = useState('help');
  const [text, setText] = useState({ help: null, terms: null, consent: null, corner: null });
  const [busy, run] = useAction();
  const h = useLoad(() => get('/pages/help'), []);
  const t = useLoad(() => get('/pages/terms'), []);
  const cs = useLoad(() => get('/pages/consent'), []);
  const cc = useLoad(() => get('/pages/corner'), []);
  const defaults = { ...DEFAULT_PAGES, consent: cs.data?.defaultText || '' };
  useEffect(() => { if (h.data && t.data && cs.data && cc.data && text.help === null) setText({ help: h.data.text || DEFAULT_PAGES.help, terms: t.data.text || DEFAULT_PAGES.terms, consent: cs.data.text || cs.data.defaultText, corner: cc.data.text || DEFAULT_PAGES.corner }); }, [h.data, t.data, cs.data, cc.data]); // eslint-disable-line react-hooks/exhaustive-deps
  if (text.help === null) return <Spinner />;
  return (
    <div>
      <Seg value={kind} onChange={setKind} options={[{ value: 'help', label: 'Help' }, { value: 'terms', label: 'T&C' }, { value: 'corner', label: "Collector's Corner" }, { value: 'consent', label: 'Partner consent' }]} />
      {kind === 'consent' && <p className="small t-muted">New partners must tick “I agree” under this letter when they register. The signed copy is kept with their request (Admin → Partner requests). <b>{'{name}'}</b>, <b>{'{business}'}</b>, <b>{'{date}'}</b> and <b>{'{site}'}</b> are filled in automatically.</p>}
      <Input as="textarea" rows={14} className="mono-area mt" label={kind === 'help' ? 'Help page' : kind === 'terms' ? 'Terms & Conditions page' : kind === 'corner' ? "Collector's Corner page" : 'Partner consent letter'} value={text[kind]} onChange={(e) => setText({ ...text, [kind]: e.target.value })}
        hint={'"# " at the start = heading, "- " = point, **word** = bold, empty line = new paragraph.'} />
      {kind === 'consent' && <div className="consent mb"><div className="consent-head"><FileText size={15} />Preview</div><div className="consent-body"><RichText text={text.consent.replace(/\{name\}/g, 'Ravi Kumar').replace(/\{business\}/g, 'Ravi Coins').replace(/\{site\}/g, '369numis').replace(/\{date\}/g, new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }))} /></div></div>}
      <div className="flex gap wrap">
        <Btn busy={busy} onClick={() => run(() => put('/admin/pages', text), 'Pages saved')}>Save pages</Btn>
        {kind !== 'consent' && <a className="btn secondary" href={'/' + kind} target="_blank" rel="noreferrer">Open page</a>}
        <button type="button" className="btn ghost" onClick={() => setText({ ...text, [kind]: defaults[kind] })}><RotateCcw size={16} />Default text</button>
      </div>
    </div>
  );
}

/** The partner consent letter, filled in with the partner's name and business, with the "I agree" tick. */
export function ConsentLetter({ name, business, checked, onChange, dark }) {
  const { settings } = useApp();
  const c = useLoad(() => get('/pages/consent'), []);
  const site = settings?.branding?.appName || '369numis';
  const raw = c.data ? (c.data.text || c.data.defaultText || '') : '';
  const date = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
  const text = raw.replace(/\{name\}/g, name || '(your name)').replace(/\{business\}/g, business || '(your business)').replace(/\{site\}/g, site).replace(/\{date\}/g, date);
  return (
    <div className={'consent' + (dark ? ' dark' : '')}>
      <div className="consent-head"><FileText size={15} />Partner consent letter <small>please read</small></div>
      <div className="consent-body" tabIndex={0}>{c.data ? <RichText text={text} /> : <Spinner />}</div>
      <label className="consent-ok"><input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} /><span>I have read this consent letter and the <Link to="/terms" target="_blank">Terms &amp; Conditions</Link>, and I agree.</span></label>
    </div>
  );
}
