/* Personal rails for signed-in shoppers (profile and shop home). Built in the browser from the shop's product list
   (GET /api/market) and the shopper's own signals (GET /api/me/for-you: recently viewed, bought, wishlist).
   Never used for signed-out visitors. Fair: at most PER_SELLER pieces from one seller in a rail; sold-out pieces never shown. */
import { get, post } from '../api';

const PER_SELLER = 2;
export const keyOf = (i) => `${i.shop}:${i.id}`;

function capPerSeller(list, n) {
  const per = new Map(); const out = [];
  for (const i of list) {
    const c = per.get(i.shop) || 0;
    if (c >= PER_SELLER) continue;
    per.set(i.shop, c + 1); out.push(i);
    if (out.length >= n) break;
  }
  return out;
}

/** { recent, recommended, newest, value } lists of products. */
export function buildRails(items, fy, n = 12) {
  const all = items || [];
  const byKey = new Map(all.map((i) => [keyOf(i), i]));
  const live = all.filter((i) => i.inStock && Number(i.price) > 0);
  const recent = (fy?.recent || []).map((k) => byKey.get(k)).filter(Boolean).slice(0, n);
  const seen = new Set([...(fy?.recent || []), ...(fy?.bought || []), ...(fy?.wishlist || [])]);
  // interests: categories and countries of what the shopper looked at, saved or bought (bought and saved count more)
  const cat = new Map(); const country = new Map();
  const bump = (k, w) => { const i = byKey.get(k); if (!i) return; if (i.category) cat.set(i.category, (cat.get(i.category) || 0) + w); if (i.country) country.set(i.country, (country.get(i.country) || 0) + w); };
  (fy?.recent || []).forEach((k, idx) => bump(k, idx < 5 ? 2 : 1));
  (fy?.wishlist || []).forEach((k) => bump(k, 3));
  (fy?.bought || []).forEach((k) => bump(k, 3));
  const score = (i) => (cat.get(i.category) || 0) * 2 + (country.get(i.country) || 0);
  const recommended = cat.size || country.size
    ? capPerSeller(live.filter((i) => !seen.has(keyOf(i)) && score(i) > 0).sort((a, b) => score(b) - score(a) || String(b.created_at).localeCompare(String(a.created_at))), n)
    : [];
  const newest = capPerSeller([...live].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))), n);
  // great value: the lowest prices, in the shopper's favourite categories first when there are enough
  const cheap = [...live].sort((a, b) => Number(a.price) - Number(b.price));
  const fav = cheap.filter((i) => cat.has(i.category));
  const value = capPerSeller(fav.length >= 6 ? [...fav, ...cheap.filter((i) => !cat.has(i.category))] : cheap, n);
  return { recent, recommended, newest, value };
}

/** Tells the server a signed-in shopper opened a product (members-only history). Never throws. */
export function noteView(me, slug, id) {
  if (!me?.user || !slug || !id) return;
  post('/me/recent', { shop: slug, id: Number(id) }, { keepalive: true }).catch(() => {});
}

export const loadForYou = (me) => (me?.user ? get('/me/for-you').catch(() => ({ recent: [], bought: [], wishlist: [] })) : Promise.resolve(null));
