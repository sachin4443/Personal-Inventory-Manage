/* The small shop helpers the home page needs at once (cart counter, prices, photo links, delivery line, the shop-closed
   card). The cart, checkout and order screens are in Shop.jsx, which loads only when one of them is opened. */
import React, { useEffect, useRef, useState } from 'react';
import { Store } from 'lucide-react';

/* ---------------- cart (kept on this phone / browser, per shop) ---------------- */
export const cartKey = (slug) => `sh_cart_${slug}`;
export function readCart(slug) { try { return JSON.parse(localStorage.getItem(cartKey(slug)) || '[]'); } catch (e) { return []; } }
export function useCart(slug) {
  const [cart, setCart] = useState(() => readCart(slug));
  useEffect(() => {
    const on = (e) => { if (e.key === cartKey(slug)) setCart(readCart(slug)); };
    window.addEventListener('storage', on);
    return () => window.removeEventListener('storage', on);
  }, [slug]);
  // every change starts from the latest saved cart, so several changes in a row (add all selected) all count
  const latest = useRef(cart);
  latest.current = cart;
  const save = (c) => { latest.current = c; setCart(c); try { localStorage.setItem(cartKey(slug), JSON.stringify(c)); } catch (e) { /* ignore */ } };
  return {
    cart,
    count: cart.reduce((s, l) => s + l.qty, 0),
    add(item, qty = 1) {
      const c = latest.current.map((l) => ({ ...l })); const ex = c.find((l) => l.id === item.id);
      const max = Math.max(1, Math.floor(item.stock || 1));
      if (ex) ex.qty = Math.min(max, ex.qty + qty); else c.push({ id: item.id, qty: Math.min(max, qty), name: item.name, price: item.price, photo: item.photos?.[0] || null, code: item.code, stock: item.stock });
      save(c);
    },
    setQty(id, qty) { save(latest.current.map((l) => (l.id === id ? { ...l, qty: Math.max(1, Math.min(Math.floor(l.stock || qty), qty)) } : l))); },
    remove(id) { save(latest.current.filter((l) => l.id !== id)); },
    /** the cart as it is now, and putting it back (Undo after add / remove / clear) */
    snapshot() { return latest.current.map((l) => ({ ...l })); },
    restore(lines) { save((lines || []).map((l) => ({ ...l }))); },
    clear() { save([]); },
    replace: save
  };
}

/* every shop's cart together (home page with every partner): each item goes to its own shop's cart; each shop gets its own order */
const cartSlugs = () => { const out = []; try { for (let k = 0; k < localStorage.length; k++) { const key = localStorage.key(k); if (key && key.startsWith('sh_cart_')) out.push(key.slice(8)); } } catch (e) { /* ignore */ } return out.sort(); };
export function useAllCarts() {
  const [, setV] = useState(0);
  const bump = () => setV((x) => x + 1);
  useEffect(() => {
    const on = (e) => { if (!e.key || e.key.startsWith('sh_cart_')) bump(); };
    window.addEventListener('storage', on);
    return () => window.removeEventListener('storage', on);
  }, []);
  const carts = cartSlugs().map((slug) => ({ slug, lines: readCart(slug) })).filter((c) => c.lines.length);
  const lines = carts.flatMap((c) => c.lines.map((l) => ({ ...l, shop: c.slug })));
  const write = (slug, c) => { try { if (c.length) localStorage.setItem(cartKey(slug), JSON.stringify(c)); else localStorage.removeItem(cartKey(slug)); } catch (e) { /* ignore */ } bump(); };
  return {
    carts, cart: lines, count: lines.reduce((s, l) => s + l.qty, 0),
    has: (i) => lines.some((l) => l.id === i.id && l.shop === i.shop),
    add(item, qty = 1) {
      const c = readCart(item.shop); const ex = c.find((l) => l.id === item.id);
      const max = Math.max(1, Math.floor(item.stock || 1));
      if (ex) ex.qty = Math.min(max, ex.qty + qty); else c.push({ id: item.id, qty: Math.min(max, qty), name: item.name, price: item.price, photo: item.photos?.[0] || null, code: item.code, stock: item.stock });
      write(item.shop, c);
    },
    remove(slug, id) { write(slug, readCart(slug).filter((l) => l.id !== id)); },
    setQty(slug, id, qty) { write(slug, readCart(slug).map((l) => (l.id === id ? { ...l, qty: Math.max(1, Math.min(Math.floor(l.stock || qty), qty)) } : l))); },
    /** every shop's cart as it is now, and putting them back (Undo) */
    snapshot() { return Object.fromEntries(cartSlugs().map((slug) => [slug, readCart(slug)])); },
    restore(snap) { const s = snap || {}; for (const slug of new Set([...cartSlugs(), ...Object.keys(s)])) write(slug, s[slug] || []); }
  };
}

export const money = (n, cur = '₹') => cur + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
/** A shop photo: the small thumbnail; size = a number for a screen-size copy (w px); true for the photo as uploaded (zoom). */
// size: px of the copy (the server keeps 160 / 240 / 320 / 480 / 720 / 1080 / 1600, as AVIF / WebP / JPEG); true = the photo as uploaded (zoom)
export const photoUrl = (slug, id, size = 320) => `/api/shop/${slug}/photo/${id}${size === true ? '?full=1' : `?w=${size}`}`;
/** srcset for product cards: the browser picks the size the screen needs. */
export const cardSrcSet = (slug, id) => [160, 240, 320, 480, 720].map((w) => `${photoUrl(slug, id, w)} ${w}w`).join(', ');
export const CARD_SIZES = '(max-width: 640px) 48vw, (max-width: 1100px) 31vw, 240px';

export function Closed({ error }) {
  return <div className="auth"><div className="auth-card center"><img className="auth-logo" src="/brand/logo.png" alt="" /><div className="card"><Store size={28} /><p><b>{error?.message || 'This shop is not available.'}</b></p></div></div></div>;
}

export function deliveryLine(d, cur) {
  if (!d || (d.charge == null && d.freeAbove == null && !d.time)) return null;
  const parts = [];
  if (d.charge != null) parts.push(Number(d.charge) === 0 ? 'Free delivery' : `Delivery & handling ${money(d.charge, cur)}`);
  if (d.freeAbove != null && Number(d.charge) !== 0) parts.push(`free above ${money(d.freeAbove, cur)}`);
  if (d.time) parts.push(d.time);
  return parts.join(' · ');
}
