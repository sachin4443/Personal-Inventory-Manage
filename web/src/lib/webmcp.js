/**
 * WebMCP: read-only tools this page offers to an AI agent running in the browser (navigator.modelContext, the
 * W3C Web Machine Learning group's draft). Loaded only when the browser has it, so for everyone else nothing changes
 * and nothing extra is downloaded.
 *
 * Every tool sees exactly what an anonymous visitor sees: requests go without cookies (credentials: 'omit'), to the
 * same public API the shop uses, marked "X-Agent-Tool" so the server rate-limits and counts them. No tool buys,
 * signs in, or reads anyone's account, orders, addresses or a seller's private details.
 */
const TOOL_GAP_MS = 250; // at most ~4 calls a second from this page, on top of the server's limit
let last = 0;

async function call(tool, path) {
  const wait = last + TOOL_GAP_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  last = Date.now();
  const res = await fetch('/api' + path, { credentials: 'omit', headers: { Accept: 'application/json', 'X-Agent-Tool': tool } });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.ok) throw new Error((j.error && j.error.message) || `The shop answered ${res.status}.`);
  return j.data;
}
const reply = (data) => ({ content: [{ type: 'text', text: JSON.stringify(data) }] });
const text = (x, n = 120) => String(x == null ? '' : x).slice(0, n);

/** /shop/<shop>/p/<id>-name, a full product URL, or { shop, id } → { shop, id } */
function productRef(input) {
  const m = /\/shop\/([a-z0-9-]{1,60})\/p\/(\d{1,12})/.exec(String(input.url || ''));
  if (m) return { shop: m[1], id: Number(m[2]) };
  const shop = String(input.shop || '').trim(); const id = Number(input.id);
  if (!/^[a-z0-9-]{1,60}$/.test(shop) || !Number.isInteger(id) || id < 1) throw new Error('Give the product url, or its shop and id from search_products.');
  return { shop, id };
}

export const TOOLS = [
  {
    name: 'search_products',
    description: 'Search the coins, banknotes and collectibles for sale. Returns up to 20 products with name, price in Indian rupees, availability, category, country, denomination, year, grade, link and photo.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words to look for, e.g. "british india 1 rupee 1940" or "fancy number 786".' },
        category: { type: 'string', description: 'Exact category name from list_collections.' },
        country: { type: 'string' },
        min_price: { type: 'number', description: 'Lowest price in rupees.' },
        max_price: { type: 'number', description: 'Highest price in rupees.' },
        in_stock: { type: 'boolean', description: 'Only items that can be bought now.' },
        limit: { type: 'number', description: '1 to 20, default 10.' }
      }
    },
    annotations: { readOnlyHint: true },
    async execute(input = {}) {
      const p = new URLSearchParams();
      for (const k of ['query', 'category', 'country']) if (input[k]) p.set(k, text(input[k]));
      for (const k of ['min_price', 'max_price', 'limit']) if (Number(input[k]) > 0) p.set(k, String(Number(input[k])));
      if (input.in_stock) p.set('in_stock', 'true');
      return reply(await call('search_products', '/tools/search?' + p));
    }
  },
  {
    name: 'get_product',
    description: 'Full details of one product: description, all specifications, current price, availability, photos, seller name and delivery terms. Use the url, or the shop and id from search_products.',
    inputSchema: { type: 'object', properties: { url: { type: 'string' }, shop: { type: 'string' }, id: { type: 'number' } } },
    annotations: { readOnlyHint: true },
    async execute(input = {}) {
      const { shop, id } = productRef(input);
      const d = await call('get_product', `/shop/${shop}/items/${id}`);
      const i = d.item || {}; const s = d.shop || {};
      return reply({
        id: i.id, shop, name: i.name, url: location.origin + `/shop/${shop}/p/${i.id}`, description: i.description || null,
        price: i.price ?? null, mrp: i.mrp && i.mrp > i.price ? i.mrp : null, currency: 'INR',
        available: i.inStock ? 'in_stock' : i.reserved ? 'reserved' : 'sold_out',
        category: i.category || null, country: i.country || null, denomination: i.denomination || null, year: i.year_series || null,
        grade: i.grade || null, signature: i.governor || null, serial: i.serial_no || null, fancy_number: i.fancy_type || null,
        mint_mark: i.mint_mark || null, metal: i.metal || null, catalogue_ref: i.catalog_ref || null,
        photos: (i.photos || []).slice(0, 10).map((f) => location.origin + `/api/shop/${shop}/photo/${f}?w=1080`),
        seller: s.name || null, delivery: s.delivery || null,
        how_to_buy: 'Add to cart on the product page and place the order; the seller confirms it and sends an invoice, then the buyer pays (UPI accepted).'
      });
    }
  },
  {
    name: 'list_collections',
    description: 'The themed collections and deal pages that have products now (with links and counts), and every product category.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
    async execute() { return reply(await call('list_collections', '/tools/collections')); }
  },
  {
    name: 'get_policies',
    description: 'The shop\'s help and terms: ordering, payment, delivery and returns, in the shop\'s own words.',
    inputSchema: { type: 'object', properties: { topic: { type: 'string', enum: ['help', 'terms'], description: 'help (default) or terms.' } } },
    annotations: { readOnlyHint: true },
    async execute(input = {}) {
      const key = input.topic === 'terms' ? 'terms' : 'help';
      const d = await call('get_policies', '/pages/' + key);
      // an empty page means the shop uses the website's built-in text
      const builtIn = d.text ? '' : (await import('../pages/InfoPages')).DEFAULT_PAGES[key];
      return reply({ topic: key, url: location.origin + '/' + key, updated: d.updatedAt || null, text: String(d.text || builtIn || '').slice(0, 20000) });
    }
  }
];

/** Offer the tools, if this browser lets pages talk to an agent; otherwise do nothing. */
export function registerTools(mc = typeof navigator !== 'undefined' ? navigator.modelContext : null) {
  if (!mc) return false;
  try {
    if (typeof mc.registerTool === 'function') { for (const t of TOOLS) mc.registerTool(t); return true; }
    if (typeof mc.provideContext === 'function') { mc.provideContext({ tools: TOOLS }); return true; }
  } catch (e) { console.warn('[webmcp]', e && e.message); }
  return false;
}
